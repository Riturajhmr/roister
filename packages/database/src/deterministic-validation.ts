import { getDatabasePool } from "./connection.js";
import { titleFitJobKey } from "./title-fit.js";

export const DETERMINISTIC_VALIDATION_VERSION = "1.0.0";
export class DeterministicValidationQueueError extends Error {
  constructor(readonly code: "missing_title_fit" | "no_eligible_leads" | "already_running" | "already_completed", message: string) { super(message); }
}

export async function enqueueDeterministicValidation(campaignId: string) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM campaigns WHERE id=$1 FOR UPDATE", [campaignId]);
    const current = await client.query("SELECT cp.id AS company_prompt_id,tp.id AS title_prompt_id,cp.source_icp_profile_id AS icp_id,icp.extracted_criteria,cj.id AS company_job_id FROM prompt_versions cp JOIN prompt_versions tp ON tp.campaign_id=cp.campaign_id AND tp.fit_stage='title_fit' AND tp.is_active=true AND tp.source_icp_profile_id=cp.source_icp_profile_id JOIN icp_profiles icp ON icp.id=cp.source_icp_profile_id AND icp.extraction_status IN ('completed','needs_review') JOIN processing_jobs cj ON cj.campaign_id=cp.campaign_id AND cj.idempotency_key=('company-fit:'||cp.id||':'||cp.source_icp_profile_id) AND cj.status='completed' WHERE cp.campaign_id=$1 AND cp.fit_stage='company_fit' AND cp.is_active=true LIMIT 1", [campaignId]);
    const context = current.rows[0] as { company_prompt_id: string; title_prompt_id: string; icp_id: string; extracted_criteria: Record<string, unknown>; company_job_id: string } | undefined;
    if (!context) throw new DeterministicValidationQueueError("missing_title_fit", "Current company-fit and title-fit prompts and completed company-fit results are required.");
    const titleKey = titleFitJobKey(context.title_prompt_id, context.icp_id, context.company_job_id, context.extracted_criteria);
    const titleJobResult = await client.query("SELECT id,status FROM processing_jobs WHERE campaign_id=$1 AND current_stage='title_fit' AND idempotency_key=$2", [campaignId, titleKey]);
    const titleJob = titleJobResult.rows[0] as { id: string; status: string } | undefined;
    if (!titleJob || titleJob.status !== "completed") throw new DeterministicValidationQueueError("missing_title_fit", "Complete the current title-fit run before deterministic validation.");
    const count = await client.query("SELECT count(*)::int AS count FROM qualification_results r JOIN leads l ON l.id=r.lead_id WHERE r.processing_job_id=$1 AND l.campaign_id=$2 AND l.ingestion_status='accepted' AND r.company_fit_status='fit' AND r.title_fit_status='fit' AND r.company_prompt_version_id=$3 AND r.title_prompt_version_id=$4 AND r.company_fit_icp_profile_id=$5 AND r.title_fit_icp_profile_id=$5 AND r.company_fit_icp_snapshot=$6::jsonb AND r.title_fit_icp_snapshot=$6::jsonb AND r.company_fit_input_fingerprint IS NOT NULL AND r.title_fit_input_fingerprint IS NOT NULL", [titleJob.id, campaignId, context.company_prompt_id, context.title_prompt_id, context.icp_id, JSON.stringify(context.extracted_criteria)]);
    const eligible = Number((count.rows[0] as { count: number }).count);
    if (!eligible) throw new DeterministicValidationQueueError("no_eligible_leads", "No leads have current company-fit and title-fit results of fit.");
    const key = `clean:${DETERMINISTIC_VALIDATION_VERSION}:${titleJob.id}`;
    let result = await client.query("INSERT INTO processing_jobs (campaign_id,current_stage,total_rows,idempotency_key) VALUES ($1,'clean',$2,$3) ON CONFLICT (campaign_id,idempotency_key) DO NOTHING RETURNING *", [campaignId, eligible, key]);
    let job = result.rows[0] as Record<string, unknown> | undefined;
    if (!job) {
      result = await client.query("SELECT * FROM processing_jobs WHERE campaign_id=$1 AND idempotency_key=$2", [campaignId, key]);
      job = result.rows[0] as Record<string, unknown> | undefined;
      const status = job?.status as string | undefined;
      if (["queued", "running", "retrying"].includes(status ?? "")) throw new DeterministicValidationQueueError("already_running", "Deterministic validation is already queued or running for this title-fit result.");
      if (status === "completed") throw new DeterministicValidationQueueError("already_completed", "Deterministic validation is already complete for this title-fit result.");
      if (status === "failed") {
        const retry = await client.query("UPDATE processing_jobs SET status='queued',retry_count=0,next_retry_at=NULL,last_error=NULL,locked_by=NULL,locked_until=NULL,completed_at=NULL,current_stage='clean',total_rows=$2,processed_rows=0,current_batch=0,updated_at=now() WHERE id=$1 RETURNING *", [(job as { id: string }).id, eligible]);
        job = retry.rows[0] as Record<string, unknown>;
      }
    }
    await client.query("UPDATE campaigns SET status='queued',updated_at=now() WHERE id=$1", [campaignId]);
    await client.query("COMMIT");
    return { job, eligible, titleJobId: titleJob.id };
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function getDeterministicValidationJobContext(jobId: string, campaignId: string, titleJobId: string) {
  const result = await getDatabasePool().query("SELECT j.id,j.status,j.idempotency_key,tj.status AS title_status,tj.idempotency_key AS title_key,cp.id AS company_prompt_id,tp.id AS title_prompt_id,icp.id AS icp_id,icp.extracted_criteria,cj.id AS company_job_id,cj.status AS company_status FROM processing_jobs j JOIN processing_jobs tj ON tj.id=$3 AND tj.campaign_id=j.campaign_id JOIN prompt_versions cp ON cp.campaign_id=j.campaign_id AND cp.fit_stage='company_fit' AND cp.is_active=true JOIN prompt_versions tp ON tp.campaign_id=j.campaign_id AND tp.fit_stage='title_fit' AND tp.is_active=true AND tp.source_icp_profile_id=cp.source_icp_profile_id JOIN icp_profiles icp ON icp.id=cp.source_icp_profile_id AND icp.extraction_status IN ('completed','needs_review') JOIN processing_jobs cj ON cj.campaign_id=j.campaign_id AND cj.idempotency_key=('company-fit:'||cp.id||':'||icp.id) WHERE j.id=$1 AND j.campaign_id=$2 AND j.current_stage='clean' AND j.idempotency_key=('clean:1.0.0:'||tj.id) LIMIT 1", [jobId, campaignId, titleJobId]);
  const row = result.rows[0] as { title_status: string; title_key: string; title_prompt_id: string; company_prompt_id: string; icp_id: string; extracted_criteria: Record<string, unknown>; company_job_id: string; company_status: string } | undefined;
  if (!row || row.title_status !== "completed" || row.company_status !== "completed" || row.title_key !== titleFitJobKey(row.title_prompt_id, row.icp_id, row.company_job_id, row.extracted_criteria)) throw new Error("Deterministic validation job no longer matches current completed company-fit and title-fit results.");
  return { titleJobId, companyPromptId: row.company_prompt_id, titlePromptId: row.title_prompt_id, icpProfileId: row.icp_id, icpSnapshot: row.extracted_criteria, companyJobId: row.company_job_id };
}

export async function getDeterministicValidationCheckpoint(jobId: string) {
  const result = await getDatabasePool().query("SELECT last_processed_row,last_committed_batch,checkpoint_data FROM processing_checkpoints WHERE processing_job_id=$1 AND stage='clean' LIMIT 1", [jobId]);
  return result.rows[0] as { last_processed_row: number | null; last_committed_batch: number; checkpoint_data: { lastProcessedLeadId?: string; [key: string]: unknown } } | undefined;
}

export async function getEligibleValidationBatch(input: { campaignId: string; titleJobId: string; afterRow: number; afterLeadId: string; limit: number }) {
  const result = await getDatabasePool().query("SELECT l.id,l.source_row_number,l.raw_data,l.original_full_name,l.original_first_name,l.original_last_name,l.original_company_name,l.original_email,l.cleaned_full_name,l.cleaned_company_name,l.normalized_email,l.email_domain FROM qualification_results r JOIN leads l ON l.id=r.lead_id WHERE r.processing_job_id=$1 AND l.campaign_id=$2 AND l.ingestion_status='accepted' AND r.company_fit_status='fit' AND r.title_fit_status='fit' AND (l.source_row_number>$3 OR (l.source_row_number=$3 AND l.id>$4)) ORDER BY l.source_row_number,l.id LIMIT $5", [input.titleJobId, input.campaignId, input.afterRow, input.afterLeadId, input.limit]);
  return result.rows as Array<{ id: string; source_row_number: number; raw_data: Record<string, unknown>; original_full_name: string | null; original_first_name: string | null; original_last_name: string | null; original_company_name: string | null; original_email: string | null; cleaned_full_name: string | null; cleaned_company_name: string | null; normalized_email: string | null; email_domain: string | null }>;
}

export async function countEligibleValidationLeads(campaignId: string, titleJobId: string) {
  const result = await getDatabasePool().query("SELECT count(*)::int AS count FROM qualification_results r JOIN leads l ON l.id=r.lead_id WHERE r.processing_job_id=$1 AND l.campaign_id=$2 AND l.ingestion_status='accepted' AND r.company_fit_status='fit' AND r.title_fit_status='fit'", [titleJobId, campaignId]);
  return Number((result.rows[0] as { count: number }).count);
}

export async function persistDeterministicValidationBatch(input: { jobId: string; campaignId: string; workerId: string; titleJobId: string; lastProcessedRow: number; lastProcessedLeadId: string; batchNumber: number; eligibleCount: number; rows: Array<{ leadId: string; sourceRowNumber: number; rawCompanyDomain: string | null; result: { normalizedEmail: string | null; emailDomain: string | null; normalizedCompanyDomain: string | null; personalEmailStatus: string; personalEmailReason: string; domainMatchStatus: string; domainMatchReason: string; cleanedFullName: string | null; nameStatus: string; nameReason: string; cleanedCompanyName: string | null; companyStatus: string; companyReason: string; status: string; reasons: string[] } }> }) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const lease = await client.query("SELECT id FROM processing_jobs WHERE id=$1 AND campaign_id=$2 AND locked_by=$3 AND status='running' AND locked_until>now() FOR UPDATE", [input.jobId, input.campaignId, input.workerId]);
    if (lease.rowCount !== 1) throw new Error("Deterministic validation lease was lost.");
    for (const item of input.rows) {
      const r = item.result;
      await client.query("INSERT INTO qualification_results (lead_id,processing_job_id,company_prompt_version_id,title_prompt_version_id,company_fit_status,company_fit_reason,company_fit_confidence,company_fit_icp_profile_id,company_fit_icp_snapshot,company_fit_evidence,company_fit_missing_information,company_fit_input_fingerprint,company_fit_metadata,title_fit_status,title_fit_reason,title_fit_confidence,title_fit_icp_profile_id,title_fit_icp_snapshot,title_fit_evidence,title_fit_missing_information,title_fit_input_fingerprint,title_fit_metadata,personal_email_check_status,personal_email_check_reason,domain_match_status,domain_match_reason,deterministic_validation_status,deterministic_validation_reasons,person_name_cleanup_status,person_name_cleanup_reason,company_name_cleanup_status,company_name_cleanup_reason,original_company_domain,normalized_company_domain,validation_version,validated_at,evaluated_at) SELECT lead_id,$2,company_prompt_version_id,title_prompt_version_id,company_fit_status,company_fit_reason,company_fit_confidence,company_fit_icp_profile_id,company_fit_icp_snapshot,company_fit_evidence,company_fit_missing_information,company_fit_input_fingerprint,company_fit_metadata,title_fit_status,title_fit_reason,title_fit_confidence,title_fit_icp_profile_id,title_fit_icp_snapshot,title_fit_evidence,title_fit_missing_information,title_fit_input_fingerprint,title_fit_metadata,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14,$15,now(),now() FROM qualification_results WHERE lead_id=$1 AND processing_job_id=$16 ON CONFLICT (lead_id,processing_job_id) DO UPDATE SET personal_email_check_status=EXCLUDED.personal_email_check_status,personal_email_check_reason=EXCLUDED.personal_email_check_reason,domain_match_status=EXCLUDED.domain_match_status,domain_match_reason=EXCLUDED.domain_match_reason,deterministic_validation_status=EXCLUDED.deterministic_validation_status,deterministic_validation_reasons=EXCLUDED.deterministic_validation_reasons,person_name_cleanup_status=EXCLUDED.person_name_cleanup_status,person_name_cleanup_reason=EXCLUDED.person_name_cleanup_reason,company_name_cleanup_status=EXCLUDED.company_name_cleanup_status,company_name_cleanup_reason=EXCLUDED.company_name_cleanup_reason,original_company_domain=EXCLUDED.original_company_domain,normalized_company_domain=EXCLUDED.normalized_company_domain,validation_version=EXCLUDED.validation_version,validated_at=now(),updated_at=now()", [item.leadId, input.jobId, r.personalEmailStatus, r.personalEmailReason, r.domainMatchStatus, r.domainMatchReason, r.status, JSON.stringify(r.reasons), r.nameStatus, r.nameReason, r.companyStatus, r.companyReason, item.rawCompanyDomain, r.normalizedCompanyDomain, DETERMINISTIC_VALIDATION_VERSION, input.titleJobId]);
      await client.query("UPDATE leads SET cleaned_full_name=$2,cleaned_company_name=$3,normalized_email=$4,email_domain=$5,original_company_domain=$6,normalized_company_domain=$7,updated_at=now() WHERE id=$1", [item.leadId, r.cleanedFullName, r.cleanedCompanyName, r.normalizedEmail, r.emailDomain, item.rawCompanyDomain, r.normalizedCompanyDomain]);
    }
    const aggregate = await client.query("SELECT count(*)::int AS processed,count(*) FILTER (WHERE r.deterministic_validation_status='passed')::int AS passed,count(*) FILTER (WHERE r.deterministic_validation_status='rejected')::int AS rejected,count(*) FILTER (WHERE r.deterministic_validation_status='needs_review')::int AS needs_review,count(*) FILTER (WHERE r.personal_email_check_status='failed')::int AS personal_rejections,count(*) FILTER (WHERE r.domain_match_status='mismatch')::int AS domain_mismatches,count(*) FILTER (WHERE r.domain_match_status='unknown')::int AS unknown_domains,count(*) FILTER (WHERE r.person_name_cleanup_status='needs_review')::int AS invalid_names,count(*) FILTER (WHERE l.cleaned_full_name IS DISTINCT FROM COALESCE(l.original_full_name,NULLIF(concat_ws(' ',l.original_first_name,l.original_last_name),'')))::int AS person_names_cleaned,count(*) FILTER (WHERE l.cleaned_company_name IS DISTINCT FROM l.original_company_name)::int AS company_names_cleaned FROM qualification_results r JOIN leads l ON l.id=r.lead_id WHERE r.processing_job_id=$1", [input.jobId]);
    const counters = aggregate.rows[0] as Record<string, number>;
    if (Number(counters.processed) > input.eligibleCount) throw new Error("Deterministic validation counters exceed the eligible lead count.");
    const checkpoint = { ...counters, lastProcessedLeadId: input.lastProcessedLeadId };
    await client.query("INSERT INTO processing_checkpoints (processing_job_id,stage,last_processed_row,last_committed_batch,checkpoint_data,updated_at) VALUES ($1,'clean',$2,$3,$4::jsonb,now()) ON CONFLICT (processing_job_id,stage) DO UPDATE SET last_processed_row=EXCLUDED.last_processed_row,last_committed_batch=EXCLUDED.last_committed_batch,checkpoint_data=EXCLUDED.checkpoint_data,updated_at=now()", [input.jobId, input.lastProcessedRow, input.batchNumber, JSON.stringify(checkpoint)]);
    await client.query("UPDATE processing_jobs SET current_stage='clean',total_rows=$2,processed_rows=$3,current_batch=$4,locked_until=now()+interval '180 seconds',heartbeat_at=now(),updated_at=now() WHERE id=$1", [input.jobId, input.eligibleCount, counters.processed, input.batchNumber]);
    await client.query("COMMIT");
    return counters;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function completeDeterministicValidationJob(jobId: string, campaignId: string, workerId: string) {
  const result = await getDatabasePool().query("UPDATE processing_jobs SET status='completed',locked_by=NULL,locked_until=NULL,completed_at=now(),last_error=NULL,heartbeat_at=now(),updated_at=now() WHERE id=$1 AND campaign_id=$2 AND locked_by=$3 AND status='running'", [jobId, campaignId, workerId]);
  if (result.rowCount !== 1) throw new Error("Deterministic validation lease was lost.");
  await getDatabasePool().query("UPDATE campaigns SET status='ready',updated_at=now() WHERE id=$1", [campaignId]);
}

export async function failDeterministicValidationJob(jobId: string, campaignId: string, workerId: string, message: string, retryable: boolean) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query("UPDATE processing_jobs SET retry_count=LEAST(retry_count+1,max_retries),status=CASE WHEN NOT $4 OR retry_count+1>=max_retries THEN 'failed'::processing_job_status ELSE 'retrying'::processing_job_status END,last_error=$3,next_retry_at=CASE WHEN NOT $4 OR retry_count+1>=max_retries THEN NULL ELSE now()+(LEAST(60,CAST(POWER(2,retry_count) AS int))*interval '1 second') END,locked_by=NULL,locked_until=NULL,updated_at=now() WHERE id=$1 AND locked_by=$2 AND status='running' RETURNING status", [jobId, workerId, message, retryable]);
    const status = (result.rows[0] as { status: string } | undefined)?.status;
    if (!status) { await client.query("ROLLBACK"); return; }
    await client.query("INSERT INTO processing_errors (campaign_id,processing_job_id,stage,error_type,error_message,is_retryable) VALUES ($1,$2,'clean','validation_job_failure',$3,$4) ON CONFLICT (processing_job_id,stage,error_type) WHERE source_row_number IS NULL DO UPDATE SET error_message=EXCLUDED.error_message,is_retryable=EXCLUDED.is_retryable,created_at=now()", [campaignId, jobId, message, retryable]);
    await client.query("UPDATE campaigns SET status=$2::campaign_status,updated_at=now() WHERE id=$1", [campaignId, status === "failed" ? "failed" : "queued"]);
    await client.query("COMMIT"); return status;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function getDeterministicValidationMetrics(campaignId: string) {
  const result = await getDatabasePool().query("SELECT j.*,c.checkpoint_data FROM processing_jobs j LEFT JOIN processing_checkpoints c ON c.processing_job_id=j.id AND c.stage='clean' WHERE j.campaign_id=$1 AND j.current_stage='clean' ORDER BY j.created_at DESC LIMIT 1", [campaignId]);
  const row = result.rows[0] as { checkpoint_data?: Record<string, unknown>; [key: string]: unknown } | undefined;
  const data = row?.checkpoint_data ?? {};
  return { job: row ?? null, counters: { eligible: row?.total_rows ?? 0, processed: row?.processed_rows ?? 0, passed: data.passed ?? 0, rejected: data.rejected ?? 0, needsReview: data.needs_review ?? 0, personalEmailRejections: data.personal_rejections ?? 0, domainMismatches: data.domain_mismatches ?? 0, unknownDomains: data.unknown_domains ?? 0, invalidNames: data.invalid_names ?? 0, personNamesCleaned: data.person_names_cleaned ?? 0, companyNamesCleaned: data.company_names_cleaned ?? 0 } };
}

export async function listDeterministicValidationResults(campaignId: string, limit: number, offset: number) {
  const status = await getDeterministicValidationMetrics(campaignId);
  if (!status.job) return { job: null, rows: [] };
  const result = await getDatabasePool().query("SELECT l.id,l.source_row_number,l.original_full_name,l.original_first_name,l.original_last_name,l.cleaned_full_name,l.original_company_name,l.cleaned_company_name,l.original_email,l.normalized_email,l.email_domain,r.normalized_company_domain,l.original_company_domain,r.personal_email_check_status,r.personal_email_check_reason,r.domain_match_status,r.domain_match_reason,r.person_name_cleanup_status,r.person_name_cleanup_reason,r.company_name_cleanup_status,r.company_name_cleanup_reason,r.deterministic_validation_status,r.deterministic_validation_reasons,r.validation_version,r.validated_at FROM qualification_results r JOIN leads l ON l.id=r.lead_id WHERE r.processing_job_id=$1 AND r.deterministic_validation_status<>'pending' ORDER BY l.source_row_number,l.id LIMIT $2 OFFSET $3", [status.job.id, limit, offset]);
  return { job: status.job, rows: result.rows };
}
