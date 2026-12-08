import {
  completeDeterministicValidationJob, countEligibleValidationLeads, failDeterministicValidationJob,
  getDeterministicValidationCheckpoint, getDeterministicValidationJobContext, getEligibleValidationBatch,
  persistDeterministicValidationBatch, renewProcessingJobLease,
} from "@roister/database";
import { parseVerifiedAliases, validateLead } from "./engine.js";

export const CLEAN_BATCH_SIZE = Math.max(1, Number.parseInt(process.env.CLEAN_BATCH_SIZE ?? "100", 10) || 100);
export const CLEAN_LEASE_SECONDS = 180;
type Job = { id: string; campaign_id: string; idempotency_key: string };
type Dependencies = {
  getContext: typeof getDeterministicValidationJobContext;
  countEligible: typeof countEligibleValidationLeads;
  getCheckpoint: typeof getDeterministicValidationCheckpoint;
  getBatch: typeof getEligibleValidationBatch;
  persistBatch: typeof persistDeterministicValidationBatch;
  complete: typeof completeDeterministicValidationJob;
  renew: typeof renewProcessingJobLease;
};
const defaults: Dependencies = { getContext: getDeterministicValidationJobContext, countEligible: countEligibleValidationLeads, getCheckpoint: getDeterministicValidationCheckpoint, getBatch: getEligibleValidationBatch, persistBatch: persistDeterministicValidationBatch, complete: completeDeterministicValidationJob, renew: renewProcessingJobLease };

function rawField(data: Record<string, unknown>, names: string[]): string | null {
  const keys = Object.keys(data);
  for (const name of names) {
    const key = keys.find((candidate) => candidate.trim().toLowerCase() === name.toLowerCase());
    const value = key ? data[key] : null;
    if (typeof value === "string" && value.trim()) return value;
  }
  return null;
}

export async function processDeterministicValidationJob(job: Job, workerId: string, overrides: Partial<Dependencies> = {}, env: NodeJS.ProcessEnv = process.env) {
  const match = /^clean:1\.0\.0:([0-9a-f-]{36})$/u.exec(job.idempotency_key);
  if (!match) throw new Error("Deterministic validation job key is invalid.");
  const titleJobId = match[1]!;
  const dependencies = { ...defaults, ...overrides };
  const batchSize = Number(env.CLEAN_BATCH_SIZE ?? CLEAN_BATCH_SIZE);
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 3000) throw new Error("CLEAN_BATCH_SIZE must be an integer from 1 through 3000.");
  const context = await dependencies.getContext(job.id, job.campaign_id, titleJobId);
  const eligibleCount = await dependencies.countEligible(job.campaign_id, titleJobId);
  const checkpoint = await dependencies.getCheckpoint(job.id);
  let afterRow = checkpoint?.last_processed_row ?? 0;
  let afterLeadId = checkpoint?.checkpoint_data?.lastProcessedLeadId ?? "";
  let batchNumber = checkpoint?.last_committed_batch ?? 0;
  let leaseLost = false;
  let renewing = false;
  const heartbeat = setInterval(() => { if (renewing || leaseLost) return; renewing = true; void dependencies.renew(job.id, workerId, CLEAN_LEASE_SECONDS).then((renewed) => { if (!renewed) leaseLost = true; }).catch(() => { leaseLost = true; }).finally(() => { renewing = false; }); }, Math.floor(CLEAN_LEASE_SECONDS * 1000 / 3));
  heartbeat.unref?.();
  try {
    while (!leaseLost) {
      const rows = await dependencies.getBatch({ campaignId: job.campaign_id, titleJobId, afterRow, afterLeadId, limit: batchSize });
      if (!rows.length) break;
      const aliases = parseVerifiedAliases(env.VERIFIED_COMPANY_DOMAIN_ALIASES);
      const writes = rows.map((row) => {
        const raw = row.raw_data ?? {};
        const email = row.original_email ?? rawField(raw, ["Email", "Email Address", "Work Email"]);
        const personName = row.original_full_name ?? ([row.original_first_name, row.original_last_name].filter(Boolean).join(" ") || rawField(raw, ["Full Name", "Name", "Contact Name"]));
        const companyName = row.original_company_name ?? rawField(raw, ["Company Name", "Company"]);
        const companyDomain = rawField(raw, ["Company Domain", "Company Website", "Website", "Company URL"]);
        const result = validateLead({ email, personName, companyName, companyDomain }, aliases);
        return { leadId: row.id, sourceRowNumber: row.source_row_number, rawCompanyDomain: companyDomain, result };
      });
      const last = rows.at(-1)!;
      batchNumber++;
      await dependencies.persistBatch({ jobId: job.id, campaignId: job.campaign_id, workerId, titleJobId: context.titleJobId, lastProcessedRow: last.source_row_number, lastProcessedLeadId: last.id, batchNumber, eligibleCount, rows: writes });
      afterRow = last.source_row_number; afterLeadId = last.id;
    }
    if (leaseLost) return;
    await dependencies.getContext(job.id, job.campaign_id, titleJobId);
    await dependencies.complete(job.id, job.campaign_id, workerId);
  } finally { clearInterval(heartbeat); }
}

export async function recordDeterministicValidationFailure(job: Job, workerId: string, error: unknown) {
  const message = error instanceof Error ? error.message : "Deterministic validation failed.";
  const permanent = /job key is invalid|no longer matches/u.test(message);
  return failDeterministicValidationJob(job.id, job.campaign_id, workerId, message.slice(0, 2000), !permanent);
}

