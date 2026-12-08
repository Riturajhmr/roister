import {
  completeTitleFitJob, countEligibleTitleFitLeads, failTitleFitJob, findTitleFitCache, getEligibleTitleFitLeadBatch,
  getTitleFitCheckpoint, getTitleFitJobContext, persistTitleFitBatch, persistTitleFitCaches, renewProcessingJobLease,
  type TitleFitEvaluationWrite, type TitleFitLeadWrite,
} from "@roister/database";
import { extractedIcpSchema, titleFitResponseSchema } from "@roister/qualification";
import { createTitleFitLlmAdapter, retryTransient } from "../icp/llm.js";
import { mapConcurrent } from "../company-fit/engine.js";
import { buildPersonInput, titleFitFingerprint, validateTitleFitResponse, type PersonInput, type TitleFitLlmAdapter } from "./engine.js";
import { getLlmStartRateLimiter } from "../llm-rate-limit.js";

export const TITLE_FIT_LEASE_SECONDS = 180;
export const DEFAULT_TITLE_FIT_BATCH_SIZE = 50;
type ClaimedJob = { id: string; campaign_id: string; idempotency_key: string };
type Context = Awaited<ReturnType<typeof getTitleFitJobContext>>;
type CacheRow = Awaited<ReturnType<typeof findTitleFitCache>>[number];
type Dependencies = {
  getContext: typeof getTitleFitJobContext;
  getCheckpoint: typeof getTitleFitCheckpoint;
  countEligible: typeof countEligibleTitleFitLeads;
  getBatch: typeof getEligibleTitleFitLeadBatch;
  findCache: typeof findTitleFitCache;
  persistCaches: typeof persistTitleFitCaches;
  persistBatch: typeof persistTitleFitBatch;
  complete: typeof completeTitleFitJob;
  renew: typeof renewProcessingJobLease;
  adapter?: TitleFitLlmAdapter;
};
const defaults: Omit<Dependencies, "adapter"> = { getContext: getTitleFitJobContext, getCheckpoint: getTitleFitCheckpoint, countEligible: countEligibleTitleFitLeads, getBatch: getEligibleTitleFitLeadBatch, findCache: findTitleFitCache, persistCaches: persistTitleFitCaches, persistBatch: persistTitleFitBatch, complete: completeTitleFitJob, renew: renewProcessingJobLease };

function parseJobKey(key: string) {
  const match = /^title-fit:([0-9a-f-]{36}):([0-9a-f-]{36}):([0-9a-f-]{36}):([0-9a-f]{64})$/i.exec(key);
  if (!match) throw new Error("Title-fit job does not identify its prompt, ICP, and company-fit run.");
  return { titlePromptId: match[1]!, icpProfileId: match[2]!, companyJobId: match[3]!, icpHash: match[4]! };
}
function configInteger(env: NodeJS.ProcessEnv, key: string, fallback: number, min: number, max: number) {
  const value = env[key];
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) throw new Error(`${key} must be an integer from ${min} through ${max}.`);
  return parsed;
}
function cacheWrite(row: CacheRow): TitleFitEvaluationWrite {
  return { inputFingerprint: row.input_fingerprint, personInput: row.person_input, icpSnapshot: row.icp_snapshot, status: row.status, explanation: row.explanation, evidence: row.evidence, missingInformation: row.missing_information, confidence: row.confidence / 100, providerName: row.provider_name, modelName: row.model_name, llmCall: row.llm_call };
}
function missingTitleEvaluation(): Omit<TitleFitEvaluationWrite, "inputFingerprint" | "personInput" | "icpSnapshot"> {
  return { status: "needs_review", explanation: "The lead does not include a job title, so title fit cannot be determined.", evidence: [], missingInformation: ["Job title"], confidence: 0, providerName: "roister", modelName: "missing-title-guard-v1", llmCall: false };
}

export async function processTitleFitJob(job: ClaimedJob, workerId: string, overrides: Partial<Dependencies> = {}, env: NodeJS.ProcessEnv = process.env) {
  const { titlePromptId, icpProfileId, companyJobId, icpHash } = parseJobKey(job.idempotency_key);
  const dependencies: Dependencies = { ...defaults, ...overrides, adapter: overrides.adapter ?? createTitleFitLlmAdapter(env) };
  const adapter = dependencies.adapter;
  if (!adapter) throw new Error("Title-fit evaluation needs credentials and a model configured for the selected LLM_PROVIDER.");
  const batchSize = configInteger(env, "TITLE_FIT_BATCH_SIZE", DEFAULT_TITLE_FIT_BATCH_SIZE, 1, 500);
  const concurrency = configInteger(env, "TITLE_FIT_CONCURRENCY", 2, 1, 20);
  const rateLimit = getLlmStartRateLimiter(configInteger(env, "LLM_REQUESTS_PER_MINUTE", 60, 1, 600));
  const context: Context = await dependencies.getContext(job.id, job.campaign_id, titlePromptId, icpProfileId, companyJobId, icpHash);
  const icp = extractedIcpSchema.parse(context.profile.extractedCriteria);
  const eligibleCount = await dependencies.countEligible(job.campaign_id, companyJobId, context.companyPrompt.id, icpProfileId);
  if (!eligibleCount) throw new Error("No current company-fit leads are eligible for title-fit evaluation.");
  const checkpoint = await dependencies.getCheckpoint(job.id);
  let afterRow = checkpoint?.lastProcessedRow ?? 0;
  let afterLeadId = typeof checkpoint?.checkpointData?.lastProcessedLeadId === "string" ? checkpoint.checkpointData.lastProcessedLeadId : "";
  let batchNumber = checkpoint?.lastCommittedBatch ?? 0;
  let leaseLost = false;
  let renewing = false;
  const heartbeat = setInterval(() => {
    if (renewing || leaseLost) return;
    renewing = true;
    void dependencies.renew(job.id, workerId, TITLE_FIT_LEASE_SECONDS).then((valid) => { if (!valid) leaseLost = true; }).catch(() => { leaseLost = true; }).finally(() => { renewing = false; });
  }, Math.floor(TITLE_FIT_LEASE_SECONDS * 1000 / 3));
  try {
    while (!leaseLost) {
      const rows = await dependencies.getBatch({ campaignId: job.campaign_id, companyJobId, companyPromptId: context.companyPrompt.id, icpProfileId, afterRow, afterLeadId, limit: batchSize });
      if (!rows.length) break;
      await dependencies.getContext(job.id, job.campaign_id, titlePromptId, icpProfileId, companyJobId, icpHash);
      const groups = new Map<string, { person: PersonInput; leads: typeof rows }>();
      for (const row of rows) {
        const person = buildPersonInput(row.raw_data);
        const fingerprint = titleFitFingerprint({ campaignId: job.campaign_id, icpProfileId, icpProfile: icp as unknown as Record<string, unknown>, promptVersionId: titlePromptId, person, providerName: adapter.providerName, modelName: adapter.modelName });
        const group = groups.get(fingerprint) ?? { person, leads: [] };
        group.leads.push(row);
        groups.set(fingerprint, group);
      }
      const fingerprints = [...groups.keys()];
      const cachedRows = await dependencies.findCache(job.campaign_id, fingerprints);
      const cached = new Map(cachedRows.map((row) => [row.input_fingerprint, row]));
      const missing = fingerprints.filter((fingerprint) => !cached.has(fingerprint));
      let actualLlmCalls = 0;
      const callsByFingerprint = new Map<string, number>();
      const outcomes = await mapConcurrent(missing, concurrency, async (fingerprint) => {
        const person = groups.get(fingerprint)!.person;
        if (!person.Title && !person["Job Title"]) {
          const deterministic = missingTitleEvaluation();
          return { fingerprint, evaluation: { inputFingerprint: fingerprint, personInput: person, icpSnapshot: icp as unknown as Record<string, unknown>, ...deterministic }, error: undefined as unknown };
        }
        try {
          const raw = await retryTransient(async () => { await rateLimit(); actualLlmCalls++; callsByFingerprint.set(fingerprint, (callsByFingerprint.get(fingerprint) ?? 0) + 1); return adapter.evaluateTitle({ prompt: context.prompt.promptText, icp: icp as unknown as Record<string, unknown>, person }); });
          const parsed = validateTitleFitResponse(titleFitResponseSchema.parse(raw), person);
          return { fingerprint, evaluation: { inputFingerprint: fingerprint, personInput: person, icpSnapshot: icp as unknown as Record<string, unknown>, status: parsed.decision, explanation: parsed.explanation, evidence: parsed.evidence, missingInformation: parsed.missing_information, confidence: parsed.confidence, providerName: adapter.providerName, modelName: adapter.modelName, llmCall: true } as TitleFitEvaluationWrite, error: undefined as unknown };
        } catch (error) { return { fingerprint, evaluation: undefined, error }; }
      });
      const successful = outcomes.flatMap((item) => item.evaluation ? [item.evaluation] : []);
      const failed = outcomes.filter((item) => item.error !== undefined);
      const transient = failed.find((item) => item.error instanceof Error && "retryable" in item.error && item.error.retryable === true);
      if (transient) {
        if (successful.length || actualLlmCalls) await dependencies.persistCaches({ jobId: job.id, campaignId: job.campaign_id, workerId, titlePromptId, companyPromptId: context.companyPrompt.id, icpProfileId, companyJobId, icpSnapshot: icp as unknown as Record<string, unknown>, evaluations: successful, actualLlmCalls });
        throw transient.error;
      }
      if (leaseLost) return;
      const permanentErrors = new Map(failed.map((item) => [item.fingerprint, item.error instanceof Error && /^LLM provider returned HTTP \d+\.$/.test(item.error.message) ? item.error.message : "The title-fit provider returned an invalid or unsupported structured response."]));
      const failedEvaluations: TitleFitEvaluationWrite[] = failed.map((item) => ({ inputFingerprint: item.fingerprint, personInput: groups.get(item.fingerprint)!.person, icpSnapshot: icp as unknown as Record<string, unknown>, status: "error", explanation: permanentErrors.get(item.fingerprint)!, evidence: [], missingInformation: [], confidence: 0, providerName: adapter.providerName, modelName: adapter.modelName, llmCall: true }));
      const evaluations = [...cachedRows.map(cacheWrite), ...successful, ...failedEvaluations];
      const leadsToWrite: TitleFitLeadWrite[] = [];
      const errors: Array<{ leadId: string; sourceRowNumber: number; message: string }> = [];
      for (const [fingerprint, group] of groups) {
        const cacheRow = cached.get(fingerprint);
        const isPriorCache = Boolean(cacheRow && cacheRow.processing_job_id !== job.id);
        const isMissingTitle = !group.person.Title && !group.person["Job Title"];
        const madeProviderCall = (callsByFingerprint.get(fingerprint) ?? 0) > 0;
        const message = permanentErrors.get(fingerprint) ?? (cacheRow?.status === "error" ? cacheRow.explanation : undefined);
        group.leads.forEach((row, index) => {
          const error = message;
          if (error) errors.push({ leadId: row.id, sourceRowNumber: row.source_row_number, message: error });
          leadsToWrite.push({ id: row.id, sourceRowNumber: row.source_row_number, companyPromptVersionId: row.company_prompt_version_id, icpProfileId, icpSnapshot: row.company_fit_icp_snapshot, companyFitFingerprint: row.company_fit_input_fingerprint, companyFitReason: row.company_fit_reason, companyFitConfidence: row.company_fit_confidence, companyFitEvidence: row.company_fit_evidence ?? [], companyFitMissingInformation: row.company_fit_missing_information ?? [], companyFitMetadata: row.company_fit_metadata ?? {}, companyProviderName: row.provider_name, companyModelName: row.model_name, titleFingerprint: fingerprint, cacheReused: isPriorCache || (!madeProviderCall && !isMissingTitle) || index > 0, llmCall: madeProviderCall && index === 0, ...(error ? { error } : {}) });
        });
      }
      const last = rows.at(-1)!;
      batchNumber++;
      await dependencies.persistBatch({ jobId: job.id, campaignId: job.campaign_id, workerId, titlePromptId, companyPromptId: context.companyPrompt.id, icpProfileId, companyJobId, icpSnapshot: icp as unknown as Record<string, unknown>, lastProcessedRow: last.source_row_number, lastProcessedLeadId: last.id, batchNumber, eligibleCount, leads: leadsToWrite, evaluations, errors, actualLlmCalls });
      afterRow = last.source_row_number;
      afterLeadId = last.id;
    }
    if (!leaseLost) {
      await dependencies.getContext(job.id, job.campaign_id, titlePromptId, icpProfileId, companyJobId, icpHash);
      await dependencies.complete(job.id, job.campaign_id, workerId);
    }
  } finally { clearInterval(heartbeat); }
}

export async function recordTitleFitFailure(job: ClaimedJob, workerId: string, error: unknown) {
  const retryable = error instanceof Error && "retryable" in error && error.retryable === true;
  return failTitleFitJob(job.id, job.campaign_id, workerId, error instanceof Error ? error.message : "Title-fit evaluation failed.", retryable);
}
