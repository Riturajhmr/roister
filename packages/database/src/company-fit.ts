import { and, count, desc, eq } from "drizzle-orm";
import { getDatabase, getDatabasePool } from "./connection.js";
import { campaigns, companyFitCache, icpProfiles, leads, processingCheckpoints, processingErrors, processingJobs, promptVersions, qualificationResults } from "./schema/tables.js";

export const companyFitJobKey = (promptVersionId: string, icpProfileId: string) => `company-fit:${promptVersionId}:${icpProfileId}`;
export class CompanyFitQueueError extends Error { constructor(readonly code: "missing_import" | "missing_prompt" | "missing_icp" | "no_retained_leads" | "already_running" | "already_completed", message: string) { super(message); } }

export async function enqueueCompanyFit(campaignId: string) {
  const db = getDatabase();
  const [importJob] = await db.select({ id: processingJobs.id, status: processingJobs.status }).from(processingJobs).where(and(eq(processingJobs.campaignId, campaignId), eq(processingJobs.currentStage, "import"))).orderBy(desc(processingJobs.createdAt)).limit(1);
  if (!importJob || importJob.status !== "completed") throw new CompanyFitQueueError("missing_import", "CSV import must complete before company-fit evaluation.");
  const [prompt] = await db.select().from(promptVersions).where(and(eq(promptVersions.campaignId, campaignId), eq(promptVersions.fitStage, "company_fit"), eq(promptVersions.isActive, true))).limit(1);
  if (!prompt || !prompt.sourceIcpProfileId) throw new CompanyFitQueueError("missing_prompt", "An active company-fit prompt associated with an extracted ICP profile is required.");
  const [profile] = await db.select().from(icpProfiles).where(and(eq(icpProfiles.id, prompt.sourceIcpProfileId), eq(icpProfiles.campaignId, campaignId))).limit(1);
  if (!profile || !profile.extractedCriteria || profile.extractionStatus === "failed" || profile.extractionStatus === "pending" || profile.extractionStatus === "processing") throw new CompanyFitQueueError("missing_icp", "The active company-fit prompt's extracted ICP profile is unavailable or has no structured criteria.");
  const [retained] = await db.select({ count: count() }).from(leads).where(and(eq(leads.campaignId, campaignId), eq(leads.ingestionStatus, "accepted")));
  const retainedCount = Number(retained?.count ?? 0);
  if (!retainedCount) throw new CompanyFitQueueError("no_retained_leads", "The completed CSV import has no retained leads to evaluate.");
  const key = companyFitJobKey(prompt.id, profile.id);
  const [inserted] = await db.insert(processingJobs).values({ campaignId, currentStage: "company_fit", totalRows: retainedCount, idempotencyKey: key }).onConflictDoNothing({ target: [processingJobs.campaignId, processingJobs.idempotencyKey] }).returning();
  let [job] = inserted ? [inserted] : await db.select().from(processingJobs).where(and(eq(processingJobs.campaignId, campaignId), eq(processingJobs.idempotencyKey, key))).limit(1);
  if (!inserted && job) {
    if (["queued", "running", "retrying"].includes(job.status)) throw new CompanyFitQueueError("already_running", "Company-fit evaluation is already queued or running for these prompt and ICP versions.");
    if (job.status === "completed") throw new CompanyFitQueueError("already_completed", "Company-fit evaluation is already complete for these prompt and ICP versions.");
    if (job.status === "failed") [job] = await db.update(processingJobs).set({ status: "queued", retryCount: 0, nextRetryAt: null, lastError: null, lockedBy: null, lockedUntil: null, completedAt: null, currentStage: "company_fit", updatedAt: new Date() }).where(eq(processingJobs.id, job.id)).returning();
  }
  await db.update(campaigns).set({ status: "queued", updatedAt: new Date() }).where(eq(campaigns.id, campaignId));
  return { job, prompt, profile, retainedCount };
}

export async function getCompanyFitJobContext(jobId: string, campaignId: string, promptVersionId: string, icpProfileId: string) {
  const db = getDatabase();
  const [prompt] = await db.select().from(promptVersions).where(and(eq(promptVersions.id, promptVersionId), eq(promptVersions.campaignId, campaignId), eq(promptVersions.fitStage, "company_fit"))).limit(1);
  const [profile] = await db.select().from(icpProfiles).where(and(eq(icpProfiles.id, icpProfileId), eq(icpProfiles.campaignId, campaignId))).limit(1);
  const [job] = await db.select().from(processingJobs).where(and(eq(processingJobs.id, jobId), eq(processingJobs.campaignId, campaignId))).limit(1);
  if (!prompt || !profile || !job || prompt.sourceIcpProfileId !== profile.id || !profile.extractedCriteria) throw new Error("Company-fit job prompt or ICP snapshot is unavailable.");
  return { prompt, profile, job };
}

export async function getCompanyFitCheckpoint(jobId: string) {
  const [checkpoint] = await getDatabase().select().from(processingCheckpoints).where(and(eq(processingCheckpoints.processingJobId, jobId), eq(processingCheckpoints.stage, "company_fit"))).limit(1);
  return checkpoint ?? null;
}

export async function countRetainedCompanyLeads(campaignId: string) {
  const result = await getDatabasePool().query("SELECT count(*)::int AS count FROM leads WHERE campaign_id=$1 AND ingestion_status='accepted'", [campaignId]);
  return Number((result.rows[0] as { count: number }).count);
}

export async function getCompanyLeadBatch(campaignId: string, afterRow: number, limit: number) {
  const result = await getDatabasePool().query("SELECT id, source_row_number, raw_data FROM leads WHERE campaign_id=$1 AND ingestion_status='accepted' AND source_row_number>$2 ORDER BY source_row_number, id LIMIT $3", [campaignId, afterRow, limit]);
  return result.rows as Array<{ id: string; source_row_number: number; raw_data: Record<string, unknown> }>;
}

export async function findCompanyFitCache(campaignId: string, fingerprints: string[]) {
  if (!fingerprints.length) return [];
  const result = await getDatabasePool().query("SELECT input_fingerprint, processing_job_id, company_input, icp_snapshot, status, explanation, evidence, missing_information, confidence, provider_name, model_name FROM company_fit_cache WHERE campaign_id=$1 AND input_fingerprint=ANY($2::text[])", [campaignId, fingerprints]);
  return result.rows as Array<{ input_fingerprint: string; processing_job_id: string; company_input: Record<string, string>; icp_snapshot: Record<string, unknown>; status: "fit" | "no_fit" | "needs_review" | "error"; explanation: string; evidence: Array<{ field: string; value: string; relevance: string }>; missing_information: string[]; confidence: number; provider_name: string; model_name: string }>;
}

export type CompanyFitEvaluationWrite = {
  inputFingerprint: string; companyInput: Record<string, string>; icpSnapshot: Record<string, unknown>; status: "fit" | "no_fit" | "needs_review" | "error"; explanation: string;
  evidence: Array<{ field: string; value: string; relevance: string }>; missingInformation: string[]; confidence: number;
  providerName: string; modelName: string;
};
export type CompanyFitLeadWrite = { id: string; sourceRowNumber: number; inputFingerprint: string; icpSnapshot: Record<string, unknown>; cacheReused: boolean; providerName?: string; modelName?: string; error?: string };
export type CompanyFitCounters = { totalRetainedLeads: number; uniqueCompanyEvaluationInputs: number; llmEvaluationsExecuted: number; cachedEvaluationsReused: number; companyFitResults: number; companyNoFitResults: number; companyNeedsReviewResults: number; pendingEvaluations: number; failedEvaluations: number };

async function insertCacheRows(client: { query(text: string, values?: unknown[]): Promise<{ rows: unknown[]; rowCount: number | null }> }, input: { jobId: string; campaignId: string; promptVersionId: string; icpProfileId: string; evaluations: CompanyFitEvaluationWrite[] }) {
  for (const item of input.evaluations) await client.query("INSERT INTO company_fit_cache (campaign_id,processing_job_id,input_fingerprint,prompt_version_id,icp_profile_id,icp_snapshot,company_input,status,explanation,evidence,missing_information,confidence,provider_name,model_name) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14) ON CONFLICT (campaign_id,input_fingerprint) DO NOTHING", [input.campaignId, input.jobId, item.inputFingerprint, input.promptVersionId, input.icpProfileId, JSON.stringify(item.icpSnapshot), JSON.stringify(item.companyInput), item.status, item.explanation, JSON.stringify(item.evidence), JSON.stringify(item.missingInformation), Math.round(item.confidence * 100), item.providerName, item.modelName]);
}

export async function persistCompanyFitCaches(input: { jobId: string; campaignId: string; workerId: string; promptVersionId: string; icpProfileId: string; evaluations: CompanyFitEvaluationWrite[] }) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const lease = await client.query("SELECT id FROM processing_jobs WHERE id=$1 AND locked_by=$2 AND status='running' AND locked_until>now() FOR UPDATE", [input.jobId, input.workerId]);
    if (lease.rowCount !== 1) throw new Error("Company-fit processing lease was lost.");
    await insertCacheRows(client, input);
    await client.query("UPDATE processing_jobs SET locked_until=now()+(180*interval '1 second'),heartbeat_at=now(),updated_at=now() WHERE id=$1", [input.jobId]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function persistCompanyFitBatch(input: {
  jobId: string; campaignId: string; workerId: string; promptVersionId: string; icpProfileId: string; lastProcessedRow: number; batchNumber: number; totalRetainedLeads: number;
  leads: CompanyFitLeadWrite[]; evaluations: CompanyFitEvaluationWrite[]; errors: Array<{ leadId: string; sourceRowNumber: number; message: string }>;
}) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const lease = await client.query("SELECT id FROM processing_jobs WHERE id=$1 AND locked_by=$2 AND status='running' AND locked_until>now() FOR UPDATE", [input.jobId, input.workerId]);
    if (lease.rowCount !== 1) throw new Error("Company-fit processing lease was lost.");
    await insertCacheRows(client, input);
    for (const lead of input.leads) {
      const evaluation = input.evaluations.find((item) => item.inputFingerprint === lead.inputFingerprint);
      const error = lead.error;
      const cacheResult = evaluation ? await client.query("SELECT status,explanation,evidence,missing_information,confidence,provider_name,model_name,icp_snapshot FROM company_fit_cache WHERE campaign_id=$1 AND input_fingerprint=$2", [input.campaignId, lead.inputFingerprint]) : { rows: [], rowCount: 0 };
      const cache = cacheResult.rows[0] as { status: string; explanation: string; evidence: unknown; missing_information: unknown; confidence: number; provider_name: string; model_name: string; icp_snapshot: unknown } | undefined;
      const status = error ? "error" : cache?.status;
      const values = [lead.id, input.jobId, input.promptVersionId, status, error ?? cache?.explanation ?? "Evaluation result is unavailable.", cache?.confidence ?? null, input.icpProfileId, JSON.stringify(cache?.icp_snapshot ?? lead.icpSnapshot), JSON.stringify(cache?.evidence ?? []), JSON.stringify(cache?.missing_information ?? []), lead.inputFingerprint, JSON.stringify({ cacheReused: lead.cacheReused, companyInputFingerprint: lead.inputFingerprint }), cache?.provider_name ?? lead.providerName ?? "unknown", cache?.model_name ?? lead.modelName ?? "unknown"];
      await client.query("INSERT INTO qualification_results (lead_id,processing_job_id,company_prompt_version_id,company_fit_status,company_fit_reason,company_fit_confidence,company_fit_icp_profile_id,company_fit_icp_snapshot,company_fit_evidence,company_fit_missing_information,company_fit_input_fingerprint,company_fit_metadata,provider_name,model_name,evaluated_at) VALUES ($1,$2,$3,$4::fit_evaluation_status,$5,$6,$7,$8::jsonb,$9::jsonb,$10::jsonb,$11,$12::jsonb,$13,$14,now()) ON CONFLICT (lead_id,processing_job_id) DO UPDATE SET company_prompt_version_id=EXCLUDED.company_prompt_version_id,company_fit_status=EXCLUDED.company_fit_status,company_fit_reason=EXCLUDED.company_fit_reason,company_fit_confidence=EXCLUDED.company_fit_confidence,company_fit_icp_profile_id=EXCLUDED.company_fit_icp_profile_id,company_fit_icp_snapshot=EXCLUDED.company_fit_icp_snapshot,company_fit_evidence=EXCLUDED.company_fit_evidence,company_fit_missing_information=EXCLUDED.company_fit_missing_information,company_fit_input_fingerprint=EXCLUDED.company_fit_input_fingerprint,company_fit_metadata=EXCLUDED.company_fit_metadata,provider_name=EXCLUDED.provider_name,model_name=EXCLUDED.model_name,evaluated_at=now(),updated_at=now()", values);
    }
    for (const item of input.errors) await client.query("INSERT INTO processing_errors (campaign_id,processing_job_id,lead_id,source_row_number,stage,error_type,error_message,is_retryable) VALUES ($1,$2,$3,$4,'company_fit','company_fit_permanent_failure',$5,false) ON CONFLICT (processing_job_id,stage,source_row_number,error_type) WHERE source_row_number IS NOT NULL DO UPDATE SET error_message=EXCLUDED.error_message,created_at=now()", [input.campaignId, input.jobId, item.leadId, item.sourceRowNumber, item.message]);
    const aggregate = await client.query("SELECT count(*)::int AS processed, count(*) FILTER (WHERE company_fit_status='fit')::int AS fit, count(*) FILTER (WHERE company_fit_status='no_fit')::int AS no_fit, count(*) FILTER (WHERE company_fit_status='needs_review')::int AS needs_review, count(*) FILTER (WHERE company_fit_status='error')::int AS failed, count(DISTINCT company_fit_input_fingerprint)::int AS unique_inputs, count(*) FILTER (WHERE COALESCE((company_fit_metadata->>'cacheReused')::boolean,false))::int AS reused FROM qualification_results WHERE processing_job_id=$1", [input.jobId]);
    const counters = aggregate.rows[0] as { processed: number; fit: number; no_fit: number; needs_review: number; failed: number; unique_inputs: number; reused: number };
    const llmCallCount = await client.query("SELECT count(*)::int AS count FROM qualification_results WHERE processing_job_id=$1 AND COALESCE((company_fit_metadata->>'cacheReused')::boolean,false)=false AND company_fit_input_fingerprint IS NOT NULL", [input.jobId]);
    const llmCalls = Number((llmCallCount.rows[0] as { count: number }).count);
    const data: CompanyFitCounters = { totalRetainedLeads: input.totalRetainedLeads, uniqueCompanyEvaluationInputs: Number(counters.unique_inputs), llmEvaluationsExecuted: llmCalls, cachedEvaluationsReused: Number(counters.reused), companyFitResults: Number(counters.fit), companyNoFitResults: Number(counters.no_fit), companyNeedsReviewResults: Number(counters.needs_review), pendingEvaluations: input.totalRetainedLeads - Number(counters.processed), failedEvaluations: Number(counters.failed) };
    await client.query("INSERT INTO processing_checkpoints (processing_job_id,stage,last_processed_row,last_committed_batch,checkpoint_data,updated_at) VALUES ($1,'company_fit',$2,$3,$4::jsonb,now()) ON CONFLICT (processing_job_id,stage) DO UPDATE SET last_processed_row=EXCLUDED.last_processed_row,last_committed_batch=EXCLUDED.last_committed_batch,checkpoint_data=EXCLUDED.checkpoint_data,updated_at=now()", [input.jobId, input.lastProcessedRow, input.batchNumber, JSON.stringify(data)]);
    await client.query("UPDATE processing_jobs SET current_stage='company_fit',total_rows=$2,processed_rows=$3,current_batch=$4,locked_until=now()+(180*interval '1 second'),heartbeat_at=now(),updated_at=now() WHERE id=$1", [input.jobId, input.totalRetainedLeads, Number(counters.processed), input.batchNumber]);
    await client.query("COMMIT");
    return data;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function completeCompanyFitJob(jobId: string, campaignId: string, workerId: string) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query("UPDATE processing_jobs SET status='completed',current_stage='company_fit',locked_by=NULL,locked_until=NULL,heartbeat_at=now(),completed_at=now(),last_error=NULL,updated_at=now() WHERE id=$1 AND locked_by=$2 AND status='running' RETURNING id", [jobId, workerId]);
    if (result.rowCount !== 1) throw new Error("Company-fit processing lease was lost.");
    await client.query("UPDATE campaigns SET status='ready',updated_at=now() WHERE id=$1", [campaignId]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function failCompanyFitJob(jobId: string, campaignId: string, workerId: string, message: string, retryable: boolean) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query("UPDATE processing_jobs SET retry_count=LEAST(retry_count+1,max_retries),status=CASE WHEN NOT $4 OR retry_count+1>=max_retries THEN 'failed'::processing_job_status ELSE 'retrying'::processing_job_status END,last_error=$3,next_retry_at=CASE WHEN NOT $4 OR retry_count+1>=max_retries THEN NULL ELSE now()+(LEAST(60,CAST(POWER(2,retry_count) AS int))*interval '1 second') END,locked_by=NULL,locked_until=NULL,updated_at=now() WHERE id=$1 AND locked_by=$2 AND status='running' RETURNING status", [jobId, workerId, message, retryable]);
    const status = (result.rows[0] as { status: string } | undefined)?.status;
    if (!status) { await client.query("ROLLBACK"); return; }
    await client.query("INSERT INTO processing_errors (campaign_id,processing_job_id,stage,error_type,error_message,is_retryable) VALUES ($1,$2,'company_fit','company_fit_job_failure',$3,$4) ON CONFLICT (processing_job_id,stage,error_type) WHERE source_row_number IS NULL DO UPDATE SET error_message=EXCLUDED.error_message,is_retryable=EXCLUDED.is_retryable,created_at=now()", [campaignId, jobId, message, retryable]);
    await client.query("UPDATE campaigns SET status=$2::campaign_status,updated_at=now() WHERE id=$1", [campaignId, status === "failed" ? "failed" : "queued"]);
    await client.query("COMMIT");
    return status;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function getCompanyFitMetrics(campaignId: string) {
  const [job] = await getDatabase().select().from(processingJobs).where(and(eq(processingJobs.campaignId, campaignId), eq(processingJobs.currentStage, "company_fit"))).orderBy(desc(processingJobs.createdAt)).limit(1);
  if (!job) {
    const totalRetainedLeads = await countRetainedCompanyLeads(campaignId);
    return { job: null, counters: { totalRetainedLeads, uniqueCompanyEvaluationInputs: 0, llmEvaluationsExecuted: 0, cachedEvaluationsReused: 0, companyFitResults: 0, companyNoFitResults: 0, companyNeedsReviewResults: 0, pendingEvaluations: totalRetainedLeads, failedEvaluations: 0 }, errors: [], isCurrent: false };
  }
  const [checkpoint] = await getDatabase().select().from(processingCheckpoints).where(and(eq(processingCheckpoints.processingJobId, job.id), eq(processingCheckpoints.stage, "company_fit"))).limit(1);
  const errors = await getDatabase().select({ sourceRowNumber: processingErrors.sourceRowNumber, errorType: processingErrors.errorType, errorMessage: processingErrors.errorMessage, isRetryable: processingErrors.isRetryable, createdAt: processingErrors.createdAt }).from(processingErrors).where(eq(processingErrors.processingJobId, job.id)).orderBy(desc(processingErrors.createdAt)).limit(50);
  const retainedLeads = await countRetainedCompanyLeads(campaignId);
  const [activePrompt] = await getDatabase().select({ promptId: promptVersions.id, icpProfileId: promptVersions.sourceIcpProfileId }).from(promptVersions).where(and(eq(promptVersions.campaignId, campaignId), eq(promptVersions.fitStage, "company_fit"), eq(promptVersions.isActive, true))).limit(1);
  const currentKey = activePrompt?.promptId && activePrompt.icpProfileId ? companyFitJobKey(activePrompt.promptId, activePrompt.icpProfileId) : null;
  const counters = { totalRetainedLeads: retainedLeads, uniqueCompanyEvaluationInputs: 0, llmEvaluationsExecuted: 0, cachedEvaluationsReused: 0, companyFitResults: 0, companyNoFitResults: 0, companyNeedsReviewResults: 0, pendingEvaluations: retainedLeads, failedEvaluations: 0, ...(checkpoint?.checkpointData ?? {}) };
  return { job, counters, errors, isCurrent: job.idempotencyKey === currentKey };
}

export async function listCompanyFitResults(campaignId: string, limit: number, offset: number) {
  const [job] = await getDatabase().select().from(processingJobs).where(and(eq(processingJobs.campaignId, campaignId), eq(processingJobs.currentStage, "company_fit"))).orderBy(desc(processingJobs.createdAt)).limit(1);
  if (!job) return { job: null, rows: [] };
  const result = await getDatabasePool().query("SELECT r.lead_id,r.company_fit_status,r.company_fit_reason,r.company_fit_confidence,r.company_fit_evidence,r.company_fit_missing_information,r.company_fit_input_fingerprint,r.company_fit_icp_profile_id,r.company_fit_icp_snapshot,r.company_prompt_version_id,r.provider_name,r.model_name,r.evaluated_at,l.source_row_number,COALESCE(l.raw_data->>'Company Name',l.raw_data->>'Organization',l.original_company_name) AS company_name FROM qualification_results r JOIN leads l ON l.id=r.lead_id WHERE r.processing_job_id=$1 ORDER BY l.source_row_number,l.id LIMIT $2 OFFSET $3", [job.id, limit, offset]);
  return { job, rows: result.rows };
}

export async function getLeadCompanyFitResult(campaignId: string, leadId: string) {
  const result = await getDatabasePool().query("SELECT r.lead_id,r.company_fit_status,r.company_fit_reason,r.company_fit_confidence,r.company_fit_evidence,r.company_fit_missing_information,r.company_fit_input_fingerprint,r.company_fit_icp_profile_id,r.company_fit_icp_snapshot,r.company_prompt_version_id,r.provider_name,r.model_name,r.evaluated_at FROM qualification_results r JOIN leads l ON l.id=r.lead_id JOIN processing_jobs j ON j.id=r.processing_job_id WHERE l.campaign_id=$1 AND l.id=$2 AND j.current_stage='company_fit' ORDER BY j.created_at DESC LIMIT 1", [campaignId, leadId]);
  return result.rows[0] ?? null;
}
