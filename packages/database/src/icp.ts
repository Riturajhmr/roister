import { and, desc, eq, like } from "drizzle-orm";
import { getDatabase, getDatabasePool } from "./connection.js";
import { campaignFiles, campaigns, icpProfiles, promptVersions, processingJobs } from "./schema/tables.js";

export const icpExtractionIdempotencyKey = (sourceFileId: string) => `icp-extraction:${sourceFileId}`;
export const icpPromptGenerationKey = (sourceFileId: string, stage: "company_fit" | "title_fit") => `icp-prompts:${sourceFileId}:${stage}`;

export async function enqueueIcpExtraction(campaignId: string, sourceFileId: string) {
  const [file] = await getDatabase().select().from(campaignFiles).where(and(eq(campaignFiles.id, sourceFileId), eq(campaignFiles.campaignId, campaignId), eq(campaignFiles.fileType, "icp_pdf"), eq(campaignFiles.uploadStatus, "uploaded"))).limit(1);
  if (!file) throw new Error("An uploaded ICP PDF is required before extraction can be queued.");
  const key = icpExtractionIdempotencyKey(sourceFileId);
  const [inserted] = await getDatabase().insert(processingJobs).values({ campaignId, currentStage: "icp_extraction", idempotencyKey: key }).onConflictDoNothing({ target: [processingJobs.campaignId, processingJobs.idempotencyKey] }).returning();
  let [job] = inserted ? [inserted] : await getDatabase().select().from(processingJobs).where(and(eq(processingJobs.campaignId, campaignId), eq(processingJobs.idempotencyKey, key))).limit(1);
  const reset = Boolean(job && ["failed", "completed"].includes(job.status));
  if (reset) [job] = await getDatabase().update(processingJobs).set({ status: "queued", retryCount: 0, nextRetryAt: null, lastError: null, lockedBy: null, lockedUntil: null, completedAt: null, currentStage: "icp_extraction", updatedAt: new Date() }).where(eq(processingJobs.id, job!.id)).returning();
  if (reset) await getDatabase().update(campaigns).set({ status: "queued", updatedAt: new Date() }).where(eq(campaigns.id, campaignId));
  return job;
}

export async function getIcpSource(campaignId: string, fileId: string) {
  const [file] = await getDatabase().select().from(campaignFiles).where(and(eq(campaignFiles.id, fileId), eq(campaignFiles.campaignId, campaignId), eq(campaignFiles.fileType, "icp_pdf"), eq(campaignFiles.uploadStatus, "uploaded"))).limit(1);
  return file ?? null;
}

export async function getCampaignIcp(campaignId: string) {
  const [profile] = await getDatabase().select().from(icpProfiles).where(eq(icpProfiles.campaignId, campaignId)).orderBy(desc(icpProfiles.createdAt)).limit(1);
  return profile ?? null;
}

export async function getCampaignIcpJob(campaignId: string) {
  const [job] = await getDatabase().select({ id: processingJobs.id, status: processingJobs.status, currentStage: processingJobs.currentStage, lastError: processingJobs.lastError, createdAt: processingJobs.createdAt }).from(processingJobs).where(and(eq(processingJobs.campaignId, campaignId), like(processingJobs.idempotencyKey, "icp-extraction:%"))).orderBy(desc(processingJobs.createdAt)).limit(1);
  return job ?? null;
}

export async function getCampaignPrompts(campaignId: string) {
  return getDatabase().select().from(promptVersions).where(eq(promptVersions.campaignId, campaignId)).orderBy(promptVersions.fitStage, desc(promptVersions.versionNumber));
}

export async function savePromptVersion(input: { campaignId: string; fitStage: "company_fit" | "title_fit"; promptText: string; sourceIcpProfileId: string | null; providerName?: string | null; modelName?: string | null }, pool = getDatabasePool()) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM campaigns WHERE id = $1 FOR UPDATE", [input.campaignId]);
    const [existing] = (await client.query("SELECT COALESCE(MAX(version_number), 0) AS max FROM prompt_versions WHERE campaign_id = $1 AND fit_stage = $2", [input.campaignId, input.fitStage])).rows as Array<{ max: number }>;
    const version = Number(existing?.max ?? 0) + 1;
    await client.query("UPDATE prompt_versions SET is_active = false WHERE campaign_id = $1 AND fit_stage = $2 AND is_active = true", [input.campaignId, input.fitStage]);
    const result = await client.query("INSERT INTO prompt_versions (campaign_id, fit_stage, version_number, prompt_text, source_icp_profile_id, is_active, provider_name, model_name) VALUES ($1,$2,$3,$4,$5,true,$6,$7) RETURNING *", [input.campaignId, input.fitStage, version, input.promptText, input.sourceIcpProfileId, input.providerName ?? null, input.modelName ?? null]);
    await client.query("COMMIT");
    return result.rows[0];
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function activatePromptVersion(campaignId: string, versionId: string, pool = getDatabasePool()) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM campaigns WHERE id = $1 FOR UPDATE", [campaignId]);
    const result = await client.query("SELECT fit_stage FROM prompt_versions WHERE id = $1 AND campaign_id = $2 FOR UPDATE", [versionId, campaignId]);
    if (!result.rows[0]) { await client.query("ROLLBACK"); return null; }
    const stage = (result.rows[0] as { fit_stage: "company_fit" | "title_fit" }).fit_stage;
    await client.query("UPDATE prompt_versions SET is_active = false WHERE campaign_id = $1 AND fit_stage = $2", [campaignId, stage]);
    const updated = await client.query("UPDATE prompt_versions SET is_active = true WHERE id = $1 AND campaign_id = $2 RETURNING *", [versionId, campaignId]);
    await client.query("COMMIT");
    return updated.rows[0];
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function persistIcpExtraction(input: { jobId: string; campaignId: string; sourceFileId: string; workerId: string; sourceText: string; metadata: Record<string, unknown>; criteria: Record<string, unknown>; status: "completed" | "needs_review"; providerName: string; modelName: string; prompts: { company_fit: string; title_fit: string } }) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const lease = await client.query("SELECT id FROM processing_jobs WHERE id = $1 AND locked_by = $2 AND status = 'running' AND locked_until > now() FOR UPDATE", [input.jobId, input.workerId]);
    if (lease.rowCount !== 1) throw new Error("ICP extraction lease was lost.");
    await client.query("SELECT id FROM campaigns WHERE id = $1 FOR UPDATE", [input.campaignId]);
    const profileResult = await client.query("INSERT INTO icp_profiles (campaign_id, source_file_id, extracted_criteria, source_text, extraction_metadata, extraction_status, model_name, provider_name) VALUES ($1,$2,$3::jsonb,$4,$5::jsonb,$6,$7,$8) ON CONFLICT (source_file_id) DO UPDATE SET extracted_criteria = EXCLUDED.extracted_criteria, source_text = EXCLUDED.source_text, extraction_metadata = EXCLUDED.extraction_metadata, extraction_status = EXCLUDED.extraction_status, extraction_error = NULL, model_name = EXCLUDED.model_name, provider_name = EXCLUDED.provider_name, updated_at = now() RETURNING id", [input.campaignId, input.sourceFileId, JSON.stringify(input.criteria), input.sourceText, JSON.stringify(input.metadata), input.status, input.modelName, input.providerName]);
    const profileId = (profileResult.rows[0] as { id: string }).id;
    for (const stage of ["company_fit", "title_fit"] as const) {
      const key = icpPromptGenerationKey(input.sourceFileId, stage);
      const found = await client.query("SELECT id FROM prompt_versions WHERE generation_key = $1", [key]);
      if (found.rowCount) continue;
      const max = await client.query("SELECT COALESCE(MAX(version_number),0) AS max FROM prompt_versions WHERE campaign_id = $1 AND fit_stage = $2", [input.campaignId, stage]);
      const version = Number((max.rows[0] as { max: number }).max) + 1;
      await client.query("UPDATE prompt_versions SET is_active = false WHERE campaign_id = $1 AND fit_stage = $2", [input.campaignId, stage]);
      await client.query("INSERT INTO prompt_versions (campaign_id,fit_stage,version_number,prompt_text,source_icp_profile_id,is_active,provider_name,model_name,generation_key) VALUES ($1,$2,$3,$4,$5,true,$6,$7,$8)", [input.campaignId, stage, version, input.prompts[stage], profileId, input.providerName, input.modelName, key]);
    }
    await client.query("UPDATE processing_jobs SET status = 'completed', current_stage = 'prompt_generation', processed_rows = 1, total_rows = 1, locked_by = NULL, locked_until = NULL, heartbeat_at = now(), last_error = NULL, completed_at = now(), updated_at = now() WHERE id = $1", [input.jobId]);
    await client.query("UPDATE campaigns SET status = 'ready', updated_at = now() WHERE id = $1", [input.campaignId]);
    await client.query("COMMIT");
    return profileId;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function markIcpNeedsReview(input: { jobId: string; campaignId: string; sourceFileId: string; workerId: string; error: string; metadata: Record<string, unknown>; sourceText?: string }) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const lease = await client.query("SELECT id FROM processing_jobs WHERE id = $1 AND locked_by = $2 AND status = 'running' AND locked_until > now() FOR UPDATE", [input.jobId, input.workerId]);
    if (lease.rowCount !== 1) throw new Error("ICP extraction lease was lost.");
    await client.query("INSERT INTO icp_profiles (campaign_id,source_file_id,extraction_status,extraction_error,extraction_metadata,source_text) VALUES ($1,$2,'needs_review',$3,$4::jsonb,$5) ON CONFLICT (source_file_id) DO UPDATE SET extraction_status='needs_review', extraction_error=EXCLUDED.extraction_error, extraction_metadata=EXCLUDED.extraction_metadata, source_text=EXCLUDED.source_text, updated_at=now()", [input.campaignId, input.sourceFileId, input.error, JSON.stringify(input.metadata), input.sourceText ?? null]);
    await client.query("INSERT INTO processing_errors (campaign_id,processing_job_id,stage,error_type,error_message,is_retryable) VALUES ($1,$2,'icp_extraction','needs_review',$3,false) ON CONFLICT DO NOTHING", [input.campaignId, input.jobId, input.error]);
    await client.query("UPDATE processing_jobs SET status='completed', current_stage='icp_extraction', locked_by=NULL, locked_until=NULL, heartbeat_at=now(), completed_at=now(), last_error=$2, updated_at=now() WHERE id=$1", [input.jobId, input.error]);
    await client.query("UPDATE campaigns SET status='ready', updated_at=now() WHERE id=$1", [input.campaignId]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function failIcpExtraction(jobId: string, campaignId: string, workerId: string, message: string, retryable: boolean) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query("UPDATE processing_jobs SET retry_count=LEAST(retry_count+1,max_retries), status=CASE WHEN NOT $4 OR retry_count+1>=max_retries THEN 'failed'::processing_job_status ELSE 'retrying'::processing_job_status END, last_error=$3, next_retry_at=CASE WHEN NOT $4 OR retry_count+1>=max_retries THEN NULL ELSE now()+ (LEAST(60,CAST(POWER(2,retry_count) AS int))*interval '1 second') END, locked_by=NULL, locked_until=NULL, updated_at=now() WHERE id=$1 AND locked_by=$2 AND status='running' RETURNING status", [jobId, workerId, message, retryable]);
    const status = (result.rows[0] as { status: string } | undefined)?.status;
    if (!status) { await client.query("ROLLBACK"); return; }
    await client.query("INSERT INTO processing_errors (campaign_id,processing_job_id,stage,error_type,error_message,is_retryable) VALUES ($1,$2,'icp_extraction','icp_extraction_failure',$3,$4) ON CONFLICT (processing_job_id,stage,error_type) WHERE source_row_number IS NULL DO UPDATE SET error_message=EXCLUDED.error_message,is_retryable=EXCLUDED.is_retryable,created_at=now()", [campaignId, jobId, message, retryable]);
    await client.query("UPDATE campaigns SET status=$2::campaign_status,updated_at=now() WHERE id=$1", [campaignId, status === "failed" ? "failed" : "queued"]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}
