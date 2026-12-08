import {
  completeCompanyFitJob, countRetainedCompanyLeads, failCompanyFitJob, findCompanyFitCache, getCompanyFitCheckpoint,
  getCompanyFitJobContext, getCompanyLeadBatch, persistCompanyFitBatch, persistCompanyFitCaches, renewProcessingJobLease,
  type CompanyFitEvaluationWrite, type CompanyFitLeadWrite,
} from "@roister/database";
import { extractedIcpSchema } from "@roister/qualification";
import { createCompanyFitLlmAdapter, retryTransient } from "../icp/llm.js";
import { buildCompanyInput, companyInputFingerprint, mapConcurrent, validateCompanyFitResponse, type CompanyFitLlmAdapter, type CompanyInput } from "./engine.js";
import { getLlmStartRateLimiter } from "../llm-rate-limit.js";

export const COMPANY_FIT_LEASE_SECONDS = 180;
export const DEFAULT_COMPANY_FIT_BATCH_SIZE = 50;
type ClaimedJob = { id: string; campaign_id: string; idempotency_key: string };
type Context = Awaited<ReturnType<typeof getCompanyFitJobContext>>;
type CacheRow = Awaited<ReturnType<typeof findCompanyFitCache>>[number];
type Dependencies = {
  getContext: typeof getCompanyFitJobContext;
  getCheckpoint: typeof getCompanyFitCheckpoint;
  countRetained: typeof countRetainedCompanyLeads;
  getBatch: typeof getCompanyLeadBatch;
  findCache: typeof findCompanyFitCache;
  persistCaches: typeof persistCompanyFitCaches;
  persistBatch: typeof persistCompanyFitBatch;
  complete: typeof completeCompanyFitJob;
  renew: typeof renewProcessingJobLease;
  adapter?: CompanyFitLlmAdapter;
};
const defaults: Omit<Dependencies, "adapter"> = { getContext: getCompanyFitJobContext, getCheckpoint: getCompanyFitCheckpoint, countRetained: countRetainedCompanyLeads, getBatch: getCompanyLeadBatch, findCache: findCompanyFitCache, persistCaches: persistCompanyFitCaches, persistBatch: persistCompanyFitBatch, complete: completeCompanyFitJob, renew: renewProcessingJobLease };

function parseJobKey(key: string) {
  const match = /^company-fit:([0-9a-f-]{36}):([0-9a-f-]{36})$/i.exec(key);
  if (!match) throw new Error("Company-fit job does not identify its prompt and ICP versions.");
  return { promptVersionId: match[1]!, icpProfileId: match[2]! };
}

function configInteger(env: NodeJS.ProcessEnv, key: string, fallback: number, min: number, max: number) {
  const value = env[key];
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) throw new Error(`${key} must be an integer from ${min} through ${max}.`);
  return parsed;
}

function cacheWrite(row: CacheRow): CompanyFitEvaluationWrite {
  return { inputFingerprint: row.input_fingerprint, companyInput: row.company_input, icpSnapshot: row.icp_snapshot, status: row.status, explanation: row.explanation, evidence: row.evidence, missingInformation: row.missing_information, confidence: row.confidence / 100, providerName: row.provider_name, modelName: row.model_name };
}

export async function processCompanyFitJob(job: ClaimedJob, workerId: string, overrides: Partial<Dependencies> = {}, env: NodeJS.ProcessEnv = process.env) {
  const { promptVersionId, icpProfileId } = parseJobKey(job.idempotency_key);
  const dependencies: Dependencies = { ...defaults, ...overrides, adapter: overrides.adapter ?? createCompanyFitLlmAdapter(env) };
  const adapter = dependencies.adapter;
  if (!adapter) throw new Error("Company-fit evaluation needs credentials and a model configured for the selected LLM_PROVIDER.");
  const batchSize = configInteger(env, "COMPANY_FIT_BATCH_SIZE", DEFAULT_COMPANY_FIT_BATCH_SIZE, 1, 500);
  const concurrency = configInteger(env, "COMPANY_FIT_CONCURRENCY", 2, 1, 20);
  const requestsPerMinute = configInteger(env, "LLM_REQUESTS_PER_MINUTE", 60, 1, 600);
  const rateLimit = getLlmStartRateLimiter(requestsPerMinute);
  const context: Context = await dependencies.getContext(job.id, job.campaign_id, promptVersionId, icpProfileId);
  const icp = extractedIcpSchema.parse(context.profile.extractedCriteria);
  const totalRetained = await dependencies.countRetained(job.campaign_id);
  if (!totalRetained) throw new Error("There are no retained leads available for company-fit evaluation.");
  const checkpoint = await dependencies.getCheckpoint(job.id);
  let afterRow = checkpoint?.lastProcessedRow ?? 0;
  let batchNumber = checkpoint?.lastCommittedBatch ?? 0;
  let leaseLost = false;
  let renewing = false;
  const heartbeat = setInterval(() => {
    if (renewing || leaseLost) return;
    renewing = true;
    void dependencies.renew(job.id, workerId, COMPANY_FIT_LEASE_SECONDS).then((valid) => { if (!valid) leaseLost = true; }).catch(() => { leaseLost = true; }).finally(() => { renewing = false; });
  }, Math.floor(COMPANY_FIT_LEASE_SECONDS * 1000 / 3));
  try {
    while (!leaseLost) {
      const leads = await dependencies.getBatch(job.campaign_id, afterRow, batchSize);
      if (!leads.length) break;
      const groups = new Map<string, { company: CompanyInput; leads: Array<{ id: string; sourceRowNumber: number }> }>();
      for (const lead of leads) {
        const company = buildCompanyInput(lead.raw_data);
        const inputFingerprint = companyInputFingerprint({ campaignId: job.campaign_id, icpProfileId, promptVersionId, providerName: adapter.providerName, modelName: adapter.modelName, icpProfile: icp as unknown as Record<string, unknown>, company });
        const group = groups.get(inputFingerprint) ?? { company, leads: [] };
        group.leads.push({ id: lead.id, sourceRowNumber: lead.source_row_number });
        groups.set(inputFingerprint, group);
      }
      const fingerprints = [...groups.keys()];
      const cachedRows = await dependencies.findCache(job.campaign_id, fingerprints);
      const cached = new Map(cachedRows.map((row) => [row.input_fingerprint, row]));
      const missing = fingerprints.filter((fingerprint) => !cached.has(fingerprint));
      const outcomes = await mapConcurrent(missing, concurrency, async (fingerprint) => {
        const group = groups.get(fingerprint)!;
        try {
          const raw = await retryTransient(async () => { await rateLimit(); return adapter.evaluateCompany({ prompt: context.prompt.promptText, icp: icp as unknown as Record<string, unknown>, company: group.company }); });
          const parsed = validateCompanyFitResponse(raw, group.company);
          return { fingerprint, evaluation: { inputFingerprint: fingerprint, companyInput: group.company, icpSnapshot: icp as unknown as Record<string, unknown>, status: parsed.status, explanation: parsed.explanation, evidence: parsed.evidence, missingInformation: parsed.missing_information, confidence: parsed.confidence, providerName: adapter.providerName, modelName: adapter.modelName } as CompanyFitEvaluationWrite, error: undefined as unknown };
        } catch (error) { return { fingerprint, evaluation: undefined, error }; }
      });
      const successful = outcomes.flatMap((outcome) => outcome.evaluation ? [outcome.evaluation] : []);
      const failed = outcomes.filter((outcome) => outcome.error !== undefined);
      const transient = failed.find((outcome) => outcome.error instanceof Error && "retryable" in outcome.error && outcome.error.retryable === true);
      if (transient) {
        if (successful.length) await dependencies.persistCaches({ jobId: job.id, campaignId: job.campaign_id, workerId, promptVersionId, icpProfileId, evaluations: successful });
        throw transient.error;
      }
      if (leaseLost) return;
      const permanentErrors = new Map(failed.map((item) => [item.fingerprint, item.error instanceof Error && /^LLM provider returned HTTP \d+\.$/.test(item.error.message) ? item.error.message : "The company-fit provider returned an invalid or unsupported structured response."]));
      const failedEvaluations: CompanyFitEvaluationWrite[] = failed.map((item) => ({ inputFingerprint: item.fingerprint, companyInput: groups.get(item.fingerprint)!.company, icpSnapshot: icp as unknown as Record<string, unknown>, status: "error", explanation: permanentErrors.get(item.fingerprint)!, evidence: [], missingInformation: [], confidence: 0, providerName: adapter.providerName, modelName: adapter.modelName }));
      const evaluations = [...cachedRows.map(cacheWrite), ...successful, ...failedEvaluations];
      const leadsForWrite: CompanyFitLeadWrite[] = [];
      const errors: Array<{ leadId: string; sourceRowNumber: number; message: string }> = [];
      for (const [fingerprint, group] of groups) {
        const wasCached = cached.has(fingerprint);
        const cacheCreatedByThisJob = cached.get(fingerprint)?.processing_job_id === job.id;
        group.leads.forEach((lead, index) => {
          const error = permanentErrors.get(fingerprint) ?? (cached.get(fingerprint)?.status === "error" ? cached.get(fingerprint)!.explanation : undefined);
          leadsForWrite.push({ id: lead.id, sourceRowNumber: lead.sourceRowNumber, inputFingerprint: fingerprint, icpSnapshot: icp as unknown as Record<string, unknown>, cacheReused: (wasCached && !cacheCreatedByThisJob) || index > 0, providerName: adapter.providerName, modelName: adapter.modelName, ...(error ? { error } : {}) });
          if (error) errors.push({ leadId: lead.id, sourceRowNumber: lead.sourceRowNumber, message: error });
        });
      }
      const lastSourceRow = leads.at(-1)!.source_row_number;
      batchNumber += 1;
      await dependencies.persistBatch({ jobId: job.id, campaignId: job.campaign_id, workerId, promptVersionId, icpProfileId, lastProcessedRow: lastSourceRow, batchNumber, totalRetainedLeads: totalRetained, leads: leadsForWrite, evaluations, errors });
      afterRow = lastSourceRow;
    }
    if (!leaseLost) await dependencies.complete(job.id, job.campaign_id, workerId);
  } finally { clearInterval(heartbeat); }
}

export async function recordCompanyFitFailure(job: ClaimedJob, workerId: string, error: unknown) {
  const retryable = error instanceof Error && "retryable" in error && error.retryable === true;
  return failCompanyFitJob(job.id, job.campaign_id, workerId, error instanceof Error ? error.message : "Company-fit evaluation failed.", retryable);
}
