import { getDatabasePool } from "./connection.js";
import { titleFitJobKey } from "./title-fit.js";

export const FINAL_QUALIFICATION_RULE_VERSION = "1.0.0";
export const DETERMINISTIC_VALIDATION_VERSION_FOR_FINAL = "1.0.0";
type Pipeline = { companyPromptId: string; titlePromptId: string; icpProfileId: string; icpSnapshot: Record<string, unknown>; companyJobId: string; titleJobId: string | null; validationJobId: string | null; titleKey: string | null; validationKey: string | null };
const finalJobKey = (pipeline: Pipeline) => `finalize:${FINAL_QUALIFICATION_RULE_VERSION}:${pipeline.titleJobId ?? "none"}:${pipeline.validationJobId ?? "none"}`;
export class FinalQualificationQueueError extends Error {
  constructor(readonly code: "prerequisite" | "already_running" | "already_completed", message: string) { super(message); }
}

async function currentPipeline(campaignId: string): Promise<Pipeline | null> {
  const pool = getDatabasePool();
  const stageResult = await pool.query("SELECT cp.id AS company_prompt_id,tp.id AS title_prompt_id,icp.id AS icp_id,icp.extracted_criteria,cj.id AS company_job_id FROM prompt_versions cp JOIN prompt_versions tp ON tp.campaign_id=cp.campaign_id AND tp.fit_stage='title_fit' AND tp.is_active=true AND tp.source_icp_profile_id=cp.source_icp_profile_id JOIN icp_profiles icp ON icp.id=cp.source_icp_profile_id AND icp.campaign_id=cp.campaign_id AND icp.extraction_status IN ('completed','needs_review') JOIN processing_jobs cj ON cj.campaign_id=cp.campaign_id AND cj.current_stage='company_fit' AND cj.idempotency_key=('company-fit:'||cp.id||':'||icp.id) AND cj.status='completed' WHERE cp.campaign_id=$1 AND cp.fit_stage='company_fit' AND cp.is_active=true LIMIT 1", [campaignId]);
  const stage = stageResult.rows[0] as { company_prompt_id: string; title_prompt_id: string; icp_id: string; extracted_criteria: Record<string, unknown>; company_job_id: string } | undefined;
  if (!stage) return null;
  const companyEligibleResult = await pool.query("SELECT count(*)::int AS count FROM qualification_results r JOIN leads l ON l.id=r.lead_id WHERE r.processing_job_id=$1 AND l.campaign_id=$2 AND l.ingestion_status='accepted' AND r.company_prompt_version_id=$3 AND r.company_fit_icp_profile_id=$4 AND r.company_fit_icp_snapshot=$5::jsonb AND r.company_fit_input_fingerprint IS NOT NULL AND r.company_fit_status='fit'", [stage.company_job_id, campaignId, stage.company_prompt_id, stage.icp_id, JSON.stringify(stage.extracted_criteria)]);
  const companyEligible = Number((companyEligibleResult.rows[0] as { count: number }).count);
  const titleKey = titleFitJobKey(stage.title_prompt_id, stage.icp_id, stage.company_job_id, stage.extracted_criteria);
  const titleResult = await pool.query("SELECT id,status FROM processing_jobs WHERE campaign_id=$1 AND current_stage='title_fit' AND idempotency_key=$2", [campaignId, titleKey]);
  const title = titleResult.rows[0] as { id: string; status: string } | undefined;
  if (companyEligible > 0 && (!title || title.status !== "completed")) return null;
  const titleJobId = title?.status === "completed" ? title.id : null;
  let validationJobId: string | null = null;
  let validationKey: string | null = null;
  if (titleJobId) {
    const titleEligibleResult = await pool.query("SELECT count(*)::int AS count FROM qualification_results r JOIN leads l ON l.id=r.lead_id WHERE r.processing_job_id=$1 AND l.campaign_id=$2 AND l.ingestion_status='accepted' AND r.title_prompt_version_id=$3 AND r.title_fit_icp_profile_id=$4 AND r.title_fit_icp_snapshot=$5::jsonb AND r.title_fit_input_fingerprint IS NOT NULL AND r.company_fit_status='fit' AND r.title_fit_status='fit'", [titleJobId, campaignId, stage.title_prompt_id, stage.icp_id, JSON.stringify(stage.extracted_criteria)]);
    const titleEligible = Number((titleEligibleResult.rows[0] as { count: number }).count);
    validationKey = `clean:${DETERMINISTIC_VALIDATION_VERSION_FOR_FINAL}:${titleJobId}`;
    const validationResult = await pool.query("SELECT id,status FROM processing_jobs WHERE campaign_id=$1 AND current_stage='clean' AND idempotency_key=$2", [campaignId, validationKey]);
    const validation = validationResult.rows[0] as { id: string; status: string } | undefined;
    if (titleEligible > 0 && (!validation || validation.status !== "completed")) return null;
    if (validation?.status === "completed") validationJobId = validation.id;
  }
  const imports = await pool.query("SELECT status FROM processing_jobs WHERE campaign_id=$1 AND current_stage='import' ORDER BY created_at DESC LIMIT 1", [campaignId]);
  if ((imports.rows[0] as { status: string } | undefined)?.status !== "completed") return null;
  return { companyPromptId: stage.company_prompt_id, titlePromptId: stage.title_prompt_id, icpProfileId: stage.icp_id, icpSnapshot: stage.extracted_criteria, companyJobId: stage.company_job_id, titleJobId, validationJobId, titleKey: titleJobId ? titleKey : null, validationKey: validationJobId ? validationKey : null };
}

export async function enqueueFinalQualification(campaignId: string) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const locked = await client.query("SELECT id FROM campaigns WHERE id=$1 FOR UPDATE", [campaignId]);
    if (locked.rowCount !== 1) throw new FinalQualificationQueueError("prerequisite", "Campaign not found.");
    const pipeline = await currentPipeline(campaignId);
    if (!pipeline) throw new FinalQualificationQueueError("prerequisite", "Current company-fit, title-fit, and deterministic validation runs must all be complete before final qualification.");
    const countResult = await client.query("SELECT count(*)::int AS total FROM leads WHERE campaign_id=$1 AND ingestion_status='accepted'", [campaignId]);
    const total = Number((countResult.rows[0] as { total: number }).total);
    if (!total) throw new FinalQualificationQueueError("prerequisite", "No accepted leads are available for final qualification.");
    const key = finalJobKey(pipeline);
    let result = await client.query("INSERT INTO processing_jobs (campaign_id,current_stage,total_rows,idempotency_key) VALUES ($1,'finalize',$2,$3) ON CONFLICT (campaign_id,idempotency_key) DO NOTHING RETURNING *", [campaignId, total, key]);
    let job = result.rows[0] as Record<string, unknown> | undefined;
    if (!job) {
      result = await client.query("SELECT * FROM processing_jobs WHERE campaign_id=$1 AND idempotency_key=$2", [campaignId, key]);
      job = result.rows[0] as Record<string, unknown> | undefined;
      const status = job?.status as string | undefined;
      if (["queued", "running", "retrying"].includes(status ?? "")) throw new FinalQualificationQueueError("already_running", "Final qualification is already queued or running for this set of stage results.");
      if (status === "completed") throw new FinalQualificationQueueError("already_completed", "Final qualification is already complete for these stage results.");
      if (status === "failed") {
        const retry = await client.query("UPDATE processing_jobs SET status='queued',retry_count=0,next_retry_at=NULL,last_error=NULL,locked_by=NULL,locked_until=NULL,completed_at=NULL,current_stage='finalize',total_rows=$2,processed_rows=0,current_batch=0,updated_at=now() WHERE id=$1 RETURNING *", [(job as { id: string }).id, total]);
        job = retry.rows[0] as Record<string, unknown>;
      }
    }
    await client.query("UPDATE campaigns SET status='queued',updated_at=now() WHERE id=$1", [campaignId]);
    await client.query("COMMIT");
    return { job, total, pipeline };
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function getFinalQualificationJobContext(jobId: string, campaignId: string, expectedKey: string) {
  const pipeline = await currentPipeline(campaignId);
  if (!pipeline || finalJobKey(pipeline) !== expectedKey) throw new Error("Final qualification job no longer matches the active prompts, ICP, and completed prerequisite runs.");
  const job = await getDatabasePool().query("SELECT id,status,idempotency_key FROM processing_jobs WHERE id=$1 AND campaign_id=$2 AND current_stage='finalize'", [jobId, campaignId]);
  const row = job.rows[0] as { id: string; status: string; idempotency_key: string } | undefined;
  if (!row || row.idempotency_key !== expectedKey) throw new Error("Final qualification job key is stale or invalid.");
  return pipeline;
}

export async function getFinalQualificationCheckpoint(jobId: string) {
  const result = await getDatabasePool().query("SELECT last_processed_row,last_committed_batch,checkpoint_data FROM processing_checkpoints WHERE processing_job_id=$1 AND stage='finalize' LIMIT 1", [jobId]);
  return result.rows[0] as { last_processed_row: number | null; last_committed_batch: number; checkpoint_data: { lastProcessedLeadId?: string; [key: string]: unknown } } | undefined;
}

export async function countFinalQualificationLeads(campaignId: string) {
  const result = await getDatabasePool().query("SELECT count(*)::int AS total FROM leads WHERE campaign_id=$1 AND ingestion_status='accepted'", [campaignId]);
  return Number((result.rows[0] as { total: number }).total);
}

export async function getFinalQualificationBatch(input: { campaignId: string; pipeline: Pipeline; afterRow: number; afterLeadId: string; limit: number }) {
  const result = await getDatabasePool().query("SELECT l.id,l.source_row_number,c.id AS company_result_id,CASE WHEN c.id IS NOT NULL AND c.company_prompt_version_id=$4 AND c.company_fit_icp_profile_id=$5 AND c.company_fit_icp_snapshot=$6::jsonb AND c.company_fit_input_fingerprint IS NOT NULL THEN c.company_fit_status ELSE NULL END AS company_fit_status,CASE WHEN c.id IS NOT NULL AND c.company_prompt_version_id=$4 AND c.company_fit_icp_profile_id=$5 AND c.company_fit_icp_snapshot=$6::jsonb AND c.company_fit_input_fingerprint IS NOT NULL THEN c.company_fit_reason ELSE NULL END AS company_fit_reason,(c.id IS NOT NULL AND c.company_prompt_version_id=$4 AND c.company_fit_icp_profile_id=$5 AND c.company_fit_icp_snapshot=$6::jsonb AND c.company_fit_input_fingerprint IS NOT NULL) AS company_fit_current,t.id AS title_result_id,CASE WHEN t.id IS NOT NULL AND t.title_prompt_version_id=$7 AND t.title_fit_icp_profile_id=$5 AND t.title_fit_icp_snapshot=$6::jsonb AND t.title_fit_input_fingerprint IS NOT NULL THEN t.title_fit_status ELSE NULL END AS title_fit_status,CASE WHEN t.id IS NOT NULL AND t.title_prompt_version_id=$7 AND t.title_fit_icp_profile_id=$5 AND t.title_fit_icp_snapshot=$6::jsonb AND t.title_fit_input_fingerprint IS NOT NULL THEN t.title_fit_reason ELSE NULL END AS title_fit_reason,(t.id IS NOT NULL AND t.title_prompt_version_id=$7 AND t.title_fit_icp_profile_id=$5 AND t.title_fit_icp_snapshot=$6::jsonb AND t.title_fit_input_fingerprint IS NOT NULL) AS title_fit_current,v.id AS validation_result_id,CASE WHEN v.id IS NOT NULL AND v.validation_version=$8 AND v.company_prompt_version_id=$4 AND v.title_prompt_version_id=$7 AND v.company_fit_icp_profile_id=$5 AND v.title_fit_icp_profile_id=$5 AND v.company_fit_icp_snapshot=$6::jsonb AND v.title_fit_icp_snapshot=$6::jsonb THEN v.deterministic_validation_status ELSE NULL END AS validation_status,CASE WHEN v.id IS NOT NULL AND v.validation_version=$8 AND v.company_prompt_version_id=$4 AND v.title_prompt_version_id=$7 AND v.company_fit_icp_profile_id=$5 AND v.title_fit_icp_profile_id=$5 AND v.company_fit_icp_snapshot=$6::jsonb AND v.title_fit_icp_snapshot=$6::jsonb THEN v.deterministic_validation_reasons ELSE NULL END AS validation_reasons,(v.id IS NOT NULL AND v.validation_version=$8 AND v.company_prompt_version_id=$4 AND v.title_prompt_version_id=$7 AND v.company_fit_icp_profile_id=$5 AND v.title_fit_icp_profile_id=$5 AND v.company_fit_icp_snapshot=$6::jsonb AND v.title_fit_icp_snapshot=$6::jsonb) AS validation_current FROM leads l LEFT JOIN qualification_results c ON c.lead_id=l.id AND c.processing_job_id=$2 LEFT JOIN qualification_results t ON t.lead_id=l.id AND t.processing_job_id=$3 LEFT JOIN qualification_results v ON v.lead_id=l.id AND v.processing_job_id=$9 WHERE l.campaign_id=$1 AND l.ingestion_status='accepted' AND (l.source_row_number>$10 OR (l.source_row_number=$10 AND l.id>$11)) ORDER BY l.source_row_number,l.id LIMIT $12", [input.campaignId, input.pipeline.companyJobId, input.pipeline.titleJobId, input.pipeline.companyPromptId, input.pipeline.icpProfileId, JSON.stringify(input.pipeline.icpSnapshot), input.pipeline.titlePromptId, DETERMINISTIC_VALIDATION_VERSION_FOR_FINAL, input.pipeline.validationJobId, input.afterRow, input.afterLeadId, input.limit]);
  return result.rows as Array<{ id: string; source_row_number: number; company_result_id: string | null; company_fit_status: string | null; company_fit_reason: string | null; company_fit_current: boolean; title_result_id: string | null; title_fit_status: string | null; title_fit_reason: string | null; title_fit_current: boolean; validation_result_id: string | null; validation_status: string | null; validation_reasons: string[] | null; validation_current: boolean }>;
}

export async function persistFinalQualificationBatch(input: { jobId: string; campaignId: string; workerId: string; pipeline: Pipeline; lastProcessedRow: number; lastProcessedLeadId: string; batchNumber: number; eligibleCount: number; rows: Array<{ leadId: string; companyResultId: string | null; titleResultId: string | null; validationResultId: string | null; finalStatus: string; reason: string; failedStages: string[]; fingerprint: string; qualifiedAt: Date | null }> }) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const lease = await client.query("SELECT id FROM processing_jobs WHERE id=$1 AND campaign_id=$2 AND current_stage='finalize' AND locked_by=$3 AND status='running' AND locked_until>now() FOR UPDATE", [input.jobId, input.campaignId, input.workerId]);
    if (lease.rowCount !== 1) throw new Error("Final qualification lease was lost.");
    const current = await client.query("SELECT 1 FROM processing_jobs fj JOIN prompt_versions cp ON cp.id=$3 AND cp.campaign_id=fj.campaign_id AND cp.fit_stage='company_fit' AND cp.is_active=true AND cp.source_icp_profile_id=$5 JOIN prompt_versions tp ON tp.id=$4 AND tp.campaign_id=fj.campaign_id AND tp.fit_stage='title_fit' AND tp.is_active=true AND tp.source_icp_profile_id=$5 JOIN icp_profiles icp ON icp.id=$5 AND icp.campaign_id=fj.campaign_id AND icp.extracted_criteria=$6::jsonb AND icp.extraction_status IN ('completed','needs_review') JOIN processing_jobs cj ON cj.id=$7 AND cj.campaign_id=fj.campaign_id AND cj.status='completed' AND cj.current_stage='company_fit' AND cj.idempotency_key=('company-fit:'||cp.id||':'||icp.id) LEFT JOIN processing_jobs tj ON tj.id=$8 AND tj.campaign_id=fj.campaign_id AND tj.status='completed' AND tj.current_stage='title_fit' AND tj.idempotency_key=$9 LEFT JOIN processing_jobs vj ON vj.id=$10 AND vj.campaign_id=fj.campaign_id AND vj.status='completed' AND vj.current_stage='clean' AND vj.idempotency_key=$11 WHERE fj.id=$1 AND fj.idempotency_key=$12 AND (($8::uuid IS NOT NULL AND tj.id=$8) OR ($8::uuid IS NULL AND NOT EXISTS (SELECT 1 FROM qualification_results cr JOIN leads cl ON cl.id=cr.lead_id WHERE cr.processing_job_id=$7 AND cl.campaign_id=fj.campaign_id AND cl.ingestion_status='accepted' AND cr.company_fit_status='fit' AND cr.company_prompt_version_id=$3 AND cr.company_fit_icp_profile_id=$5 AND cr.company_fit_icp_snapshot=$6::jsonb AND cr.company_fit_input_fingerprint IS NOT NULL))) AND (($10::uuid IS NOT NULL AND vj.id=$10) OR ($10::uuid IS NULL AND NOT EXISTS (SELECT 1 FROM qualification_results tr JOIN leads tl ON tl.id=tr.lead_id WHERE tr.processing_job_id=$8 AND tl.campaign_id=fj.campaign_id AND tl.ingestion_status='accepted' AND tr.company_fit_status='fit' AND tr.title_fit_status='fit' AND tr.title_prompt_version_id=$4 AND tr.title_fit_icp_profile_id=$5 AND tr.title_fit_icp_snapshot=$6::jsonb AND tr.title_fit_input_fingerprint IS NOT NULL)))", [input.jobId, input.campaignId, input.pipeline.companyPromptId, input.pipeline.titlePromptId, input.pipeline.icpProfileId, JSON.stringify(input.pipeline.icpSnapshot), input.pipeline.companyJobId, input.pipeline.titleJobId, input.pipeline.titleKey, input.pipeline.validationJobId, input.pipeline.validationKey, finalJobKey(input.pipeline)]);
    if (!current.rowCount) throw new Error("Stage versions changed before final qualification batch commit.");
    for (const row of input.rows) await client.query("INSERT INTO final_qualification_results (campaign_id,lead_id,processing_job_id,company_result_id,title_result_id,validation_result_id,company_prompt_version_id,title_prompt_version_id,icp_profile_id,final_status,reason,failed_stages,rule_version,qualification_fingerprint,qualified_at,evaluated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,now()) ON CONFLICT (lead_id,processing_job_id) DO UPDATE SET company_result_id=EXCLUDED.company_result_id,title_result_id=EXCLUDED.title_result_id,validation_result_id=EXCLUDED.validation_result_id,company_prompt_version_id=EXCLUDED.company_prompt_version_id,title_prompt_version_id=EXCLUDED.title_prompt_version_id,icp_profile_id=EXCLUDED.icp_profile_id,final_status=EXCLUDED.final_status,reason=EXCLUDED.reason,failed_stages=EXCLUDED.failed_stages,rule_version=EXCLUDED.rule_version,qualification_fingerprint=EXCLUDED.qualification_fingerprint,qualified_at=EXCLUDED.qualified_at,evaluated_at=now(),updated_at=now()", [input.campaignId, row.leadId, input.jobId, row.companyResultId, row.titleResultId, row.validationResultId, input.pipeline.companyPromptId, input.pipeline.titlePromptId, input.pipeline.icpProfileId, row.finalStatus, row.reason, JSON.stringify(row.failedStages), FINAL_QUALIFICATION_RULE_VERSION, row.fingerprint, row.qualifiedAt]);
    const aggregate = await client.query("SELECT count(*)::int AS evaluated,count(*) FILTER (WHERE final_status='qualified')::int AS qualified,count(*) FILTER (WHERE final_status='not_qualified')::int AS not_qualified,count(*) FILTER (WHERE final_status='needs_review')::int AS needs_review FROM final_qualification_results WHERE processing_job_id=$1", [input.jobId]);
    const counters = aggregate.rows[0] as Record<string, number>;
    if (Number(counters.evaluated) > input.eligibleCount) throw new Error("Final qualification counters exceed the accepted lead count.");
    if (Number(counters.qualified) + Number(counters.not_qualified) + Number(counters.needs_review) !== Number(counters.evaluated)) throw new Error("Final qualification outcome counters do not reconcile with persisted results.");
    const data = { ...counters, lastProcessedLeadId: input.lastProcessedLeadId };
    await client.query("INSERT INTO processing_checkpoints (processing_job_id,stage,last_processed_row,last_committed_batch,checkpoint_data,updated_at) VALUES ($1,'finalize',$2,$3,$4::jsonb,now()) ON CONFLICT (processing_job_id,stage) DO UPDATE SET last_processed_row=EXCLUDED.last_processed_row,last_committed_batch=EXCLUDED.last_committed_batch,checkpoint_data=EXCLUDED.checkpoint_data,updated_at=now()", [input.jobId, input.lastProcessedRow, input.batchNumber, JSON.stringify(data)]);
    await client.query("UPDATE processing_jobs SET current_stage='finalize',total_rows=$2,processed_rows=$3,current_batch=$4,locked_until=now()+interval '180 seconds',heartbeat_at=now(),updated_at=now() WHERE id=$1", [input.jobId, input.eligibleCount, counters.evaluated, input.batchNumber]);
    await client.query("COMMIT"); return counters;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function completeFinalQualificationJob(jobId: string, campaignId: string, workerId: string) {
  const result = await getDatabasePool().query("UPDATE processing_jobs SET status='completed',locked_by=NULL,locked_until=NULL,completed_at=now(),last_error=NULL,heartbeat_at=now(),updated_at=now() WHERE id=$1 AND campaign_id=$2 AND current_stage='finalize' AND locked_by=$3 AND status='running' AND total_rows=processed_rows", [jobId, campaignId, workerId]);
  if (result.rowCount !== 1) throw new Error("Final qualification lease was lost.");
  await getDatabasePool().query("UPDATE campaigns SET status='ready',updated_at=now() WHERE id=$1", [campaignId]);
}

export async function failFinalQualificationJob(jobId: string, campaignId: string, workerId: string, message: string, retryable: boolean) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query("UPDATE processing_jobs SET retry_count=LEAST(retry_count+1,max_retries),status=CASE WHEN NOT $4 OR retry_count+1>=max_retries THEN 'failed'::processing_job_status ELSE 'retrying'::processing_job_status END,last_error=$3,next_retry_at=CASE WHEN NOT $4 OR retry_count+1>=max_retries THEN NULL ELSE now()+(LEAST(60,CAST(POWER(2,retry_count) AS int))*interval '1 second') END,locked_by=NULL,locked_until=NULL,updated_at=now() WHERE id=$1 AND locked_by=$2 AND status='running' RETURNING status", [jobId, workerId, message, retryable]);
    const status = (result.rows[0] as { status: string } | undefined)?.status;
    if (!status) { await client.query("ROLLBACK"); return; }
    await client.query("INSERT INTO processing_errors (campaign_id,processing_job_id,stage,error_type,error_message,is_retryable) VALUES ($1,$2,'finalize','final_qualification_failure',$3,$4) ON CONFLICT (processing_job_id,stage,error_type) WHERE source_row_number IS NULL DO UPDATE SET error_message=EXCLUDED.error_message,is_retryable=EXCLUDED.is_retryable,created_at=now()", [campaignId, jobId, message, retryable]);
    await client.query("UPDATE campaigns SET status=$2::campaign_status,updated_at=now() WHERE id=$1", [campaignId, status === "failed" ? "failed" : "queued"]);
    await client.query("COMMIT"); return status;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function getFinalQualificationMetrics(campaignId: string) {
  const result = await getDatabasePool().query("SELECT j.*,c.checkpoint_data,(SELECT count(*)::int FROM processing_errors e WHERE e.processing_job_id=j.id AND e.stage='finalize') AS errors FROM processing_jobs j LEFT JOIN processing_checkpoints c ON c.processing_job_id=j.id AND c.stage='finalize' WHERE j.campaign_id=$1 AND j.current_stage='finalize' ORDER BY j.created_at DESC LIMIT 1", [campaignId]);
  const row = result.rows[0] as { id: string; idempotency_key: string; total_rows: number | null; processed_rows: number; current_batch: number; retry_count: number; status: string; completed_at: Date | null; last_error: string | null; checkpoint_data?: Record<string, number>; errors: number } | undefined;
  const pipeline = await currentPipeline(campaignId);
  const isCurrent = Boolean(row && pipeline && row.idempotency_key === finalJobKey(pipeline));
  const data = isCurrent ? row?.checkpoint_data ?? {} : {};
  return { job: isCurrent ? row ?? null : null, staleJob: row && !isCurrent ? row : null, isCurrent, prerequisitesComplete: Boolean(pipeline), counters: { totalEvaluated: isCurrent ? row?.processed_rows ?? 0 : 0, qualified: data.qualified ?? 0, notQualified: data.not_qualified ?? 0, needsReview: data.needs_review ?? 0, pending: isCurrent ? Math.max(0, (row?.total_rows ?? 0) - (row?.processed_rows ?? 0)) : 0, failed: isCurrent ? row?.errors ?? 0 : 0 } };
}

export async function listFinalQualificationResults(input: { campaignId: string; limit: number; offset: number; status?: string; search?: string; sort?: "sourceRow" | "name" }) {
  const metrics = await getFinalQualificationMetrics(input.campaignId);
  if (!metrics.job) return { job: null, total: 0, rows: [] };
  const values: unknown[] = [metrics.job.id];
  let where = "f.processing_job_id=$1";
  if (input.status && input.status !== "all") { values.push(input.status); where += ` AND f.final_status=$${values.length}`; }
  if (input.search) { values.push(`%${input.search.replace(/[\\%_]/gu, "\\$&")}%`); where += ` AND (l.cleaned_full_name ILIKE $${values.length} OR l.original_full_name ILIKE $${values.length} OR l.normalized_email ILIKE $${values.length} OR l.original_email ILIKE $${values.length} OR l.cleaned_company_name ILIKE $${values.length} OR l.original_company_name ILIKE $${values.length})`; }
  const count = await getDatabasePool().query(`SELECT count(*)::int AS count FROM final_qualification_results f JOIN leads l ON l.id=f.lead_id WHERE ${where}`, values);
  const ordering = input.sort === "name" ? "COALESCE(l.cleaned_full_name,l.original_full_name),l.id" : "l.source_row_number,l.id";
  values.push(input.limit, input.offset);
  const rows = await getDatabasePool().query(`SELECT f.id,f.lead_id,f.final_status,f.reason,f.failed_stages,f.rule_version,f.qualification_fingerprint,f.evaluated_at,f.company_result_id,f.title_result_id,f.validation_result_id,l.source_row_number,l.original_full_name,l.cleaned_full_name,l.original_first_name,l.original_last_name,l.original_title,l.original_company_name,l.cleaned_company_name,l.original_email,l.normalized_email,l.email_domain,l.original_company_domain,l.normalized_company_domain,COALESCE(l.raw_data->>'Location',l.raw_data->>'location',l.raw_data->>'City',l.raw_data->>'Country') AS location,COALESCE(l.raw_data->>'LinkedIn URL',l.raw_data->>'LinkedIn',l.raw_data->>'linkedin') AS linkedin_url,cr.company_fit_status,cr.company_fit_reason,tr.title_fit_status,tr.title_fit_reason,vr.personal_email_check_status,vr.personal_email_check_reason,vr.domain_match_status,vr.domain_match_reason,vr.deterministic_validation_status,vr.deterministic_validation_reasons FROM final_qualification_results f JOIN leads l ON l.id=f.lead_id LEFT JOIN qualification_results cr ON cr.id=f.company_result_id LEFT JOIN qualification_results tr ON tr.id=f.title_result_id LEFT JOIN qualification_results vr ON vr.id=f.validation_result_id WHERE ${where} ORDER BY ${ordering} LIMIT $${values.length - 1} OFFSET $${values.length}`, values);
  return { job: metrics.job, total: Number((count.rows[0] as { count: number }).count), rows: rows.rows };
}

const EXPORT_COLUMNS = ["Person Name", "Email", "Job Title", "Company Name", "Company Domain"];
export async function getQualifiedExportFields(campaignId: string, jobId: string) {
  const result = await getDatabasePool().query("SELECT l.raw_data FROM final_qualification_results f JOIN leads l ON l.id=f.lead_id WHERE f.processing_job_id=$1 AND f.campaign_id=$2 AND f.final_status='qualified' ORDER BY l.source_row_number,l.id LIMIT 1", [jobId, campaignId]);
  const raw = (result.rows[0] as { raw_data?: Record<string, unknown> } | undefined)?.raw_data ?? {};
  const keys = Object.keys(raw);
  const find = (patterns: string[]) => keys.find((key) => patterns.includes(key.trim().toLowerCase()));
  const location = find(["location", "city", "country", "location/country"]);
  const linkedin = find(["linkedin url", "linkedin", "person linkedin", "contact linkedin"]);
  return { columns: [...EXPORT_COLUMNS, ...(location ? ["Location"] : []), ...(linkedin ? ["LinkedIn URL"] : []), "Qualification Status"], locationKey: location, linkedinKey: linkedin };
}

export async function getQualifiedExportBatch(input: { campaignId: string; jobId: string; locationKey: string | null; linkedinKey: string | null; afterRow: number; afterLeadId: string; limit: number }) {
  const result = await getDatabasePool().query("SELECT f.final_status,l.id,l.source_row_number,l.cleaned_full_name,l.normalized_email,l.original_title,l.cleaned_company_name,l.normalized_company_domain,l.raw_data FROM final_qualification_results f JOIN leads l ON l.id=f.lead_id WHERE f.processing_job_id=$1 AND f.campaign_id=$2 AND f.final_status='qualified' AND (l.source_row_number>$3 OR (l.source_row_number=$3 AND l.id>$4)) ORDER BY l.source_row_number,l.id LIMIT $5", [input.jobId, input.campaignId, input.afterRow, input.afterLeadId, input.limit]);
  return result.rows as Array<{ id: string; source_row_number: number; final_status: "qualified" | "not_qualified" | "needs_review"; cleaned_full_name: string | null; normalized_email: string | null; original_title: string | null; cleaned_company_name: string | null; normalized_company_domain: string | null; raw_data: Record<string, unknown> }>;
}
