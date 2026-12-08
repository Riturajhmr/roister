import {
  completeFinalQualificationJob, countFinalQualificationLeads, failFinalQualificationJob, getFinalQualificationBatch,
  getFinalQualificationCheckpoint, getFinalQualificationJobContext, persistFinalQualificationBatch, renewProcessingJobLease,
} from "@roister/database";
import { evaluateFinalQualification } from "./engine.js";

export const FINAL_QUALIFICATION_BATCH_SIZE = 100;
export const FINAL_QUALIFICATION_LEASE_SECONDS = 180;
type Job = { id: string; campaign_id: string; idempotency_key: string };
type Dependencies = {
  getContext: typeof getFinalQualificationJobContext;
  getCheckpoint: typeof getFinalQualificationCheckpoint;
  countEligible: typeof countFinalQualificationLeads;
  getBatch: typeof getFinalQualificationBatch;
  persistBatch: typeof persistFinalQualificationBatch;
  complete: typeof completeFinalQualificationJob;
  renew: typeof renewProcessingJobLease;
};
const defaults: Dependencies = { getContext: getFinalQualificationJobContext, getCheckpoint: getFinalQualificationCheckpoint, countEligible: countFinalQualificationLeads, getBatch: getFinalQualificationBatch, persistBatch: persistFinalQualificationBatch, complete: completeFinalQualificationJob, renew: renewProcessingJobLease };

export async function processFinalQualificationJob(job: Job, workerId: string, overrides: Partial<Dependencies> = {}, env: NodeJS.ProcessEnv = process.env) {
  const match = /^finalize:1\.0\.0:([0-9a-f-]{36}|none):([0-9a-f-]{36}|none)$/u.exec(job.idempotency_key);
  if (!match) throw new Error("Final qualification job key is invalid.");
  const dependencies = { ...defaults, ...overrides };
  const batchSize = Number(env.FINAL_QUALIFICATION_BATCH_SIZE ?? FINAL_QUALIFICATION_BATCH_SIZE);
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 3000) throw new Error("FINAL_QUALIFICATION_BATCH_SIZE must be an integer from 1 through 3000.");
  const pipeline = await dependencies.getContext(job.id, job.campaign_id, job.idempotency_key);
  const eligibleCount = await dependencies.countEligible(job.campaign_id);
  if (!eligibleCount) throw new Error("There are no accepted campaign leads to evaluate.");
  const checkpoint = await dependencies.getCheckpoint(job.id);
  let afterRow = checkpoint?.last_processed_row ?? 0;
  let afterLeadId = checkpoint?.checkpoint_data?.lastProcessedLeadId ?? "";
  let batchNumber = checkpoint?.last_committed_batch ?? 0;
  let leaseLost = false;
  let renewing = false;
  const heartbeat = setInterval(() => {
    if (renewing || leaseLost) return;
    renewing = true;
    void dependencies.renew(job.id, workerId, FINAL_QUALIFICATION_LEASE_SECONDS).then((renewed) => { if (!renewed) leaseLost = true; }).catch(() => { leaseLost = true; }).finally(() => { renewing = false; });
  }, Math.floor(FINAL_QUALIFICATION_LEASE_SECONDS * 1000 / 3));
  heartbeat.unref?.();
  try {
    while (!leaseLost) {
      const rows = await dependencies.getBatch({ campaignId: job.campaign_id, pipeline, afterRow, afterLeadId, limit: batchSize });
      if (!rows.length) break;
      await dependencies.getContext(job.id, job.campaign_id, job.idempotency_key);
      const evaluatedAt = new Date();
      const results = rows.map((row) => {
        const input = { leadId: row.id, campaignId: job.campaign_id, companyFitStatus: row.company_fit_status, companyFitReason: row.company_fit_reason, companyFitCurrent: row.company_fit_current, titleFitStatus: row.title_fit_status, titleFitReason: row.title_fit_reason, titleFitCurrent: row.title_fit_current, validationStatus: row.validation_status, validationReasons: row.validation_reasons, validationCurrent: row.validation_current, companyResultId: row.company_result_id, titleResultId: row.title_result_id, validationResultId: row.validation_result_id, companyPromptVersionId: pipeline.companyPromptId, titlePromptVersionId: pipeline.titlePromptId, icpProfileId: pipeline.icpProfileId };
        const result = evaluateFinalQualification(input, evaluatedAt);
        return { leadId: row.id, companyResultId: row.company_fit_current ? row.company_result_id : null, titleResultId: row.title_fit_current ? row.title_result_id : null, validationResultId: row.validation_current ? row.validation_result_id : null, finalStatus: result.status, reason: result.reason, failedStages: result.failedStages, fingerprint: result.fingerprint, qualifiedAt: result.qualifiedAt };
      });
      const last = rows.at(-1)!;
      batchNumber++;
      await dependencies.persistBatch({ jobId: job.id, campaignId: job.campaign_id, workerId, pipeline, lastProcessedRow: last.source_row_number, lastProcessedLeadId: last.id, batchNumber, eligibleCount, rows: results });
      afterRow = last.source_row_number; afterLeadId = last.id;
    }
    if (leaseLost) return;
    await dependencies.getContext(job.id, job.campaign_id, job.idempotency_key);
    await dependencies.complete(job.id, job.campaign_id, workerId);
  } finally { clearInterval(heartbeat); }
}

export async function recordFinalQualificationFailure(job: Job, workerId: string, error: unknown) {
  const message = error instanceof Error ? error.message : "Final qualification failed.";
  const permanent = /job key is invalid|no longer matches|stale or invalid|versions changed/u.test(message);
  return failFinalQualificationJob(job.id, job.campaign_id, workerId, message.slice(0, 2000), !permanent);
}

