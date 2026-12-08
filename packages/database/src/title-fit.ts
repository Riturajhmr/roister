import { and, desc, eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import { getDatabase, getDatabasePool } from "./connection.js";
import { campaigns, icpProfiles, leads, processingCheckpoints, processingErrors, processingJobs, promptVersions, qualificationResults } from "./schema/tables.js";

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  return JSON.stringify(value);
}
export const titleFitIcpHash = (criteria: Record<string, unknown>) => createHash("sha256").update(stableJson(criteria)).digest("hex");
export const titleFitJobKey = (titlePromptId: string, icpProfileId: string, companyJobId: string, criteria: Record<string, unknown>) => `title-fit:${titlePromptId}:${icpProfileId}:${companyJobId}:${titleFitIcpHash(criteria)}`;
export class TitleFitQueueError extends Error {
  constructor(readonly code: "missing_import" | "missing_prompts" | "missing_icp" | "missing_company_fit" | "no_eligible_leads" | "already_running" | "already_completed", message: string) { super(message); }
}

export async function enqueueTitleFit(campaignId: string) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM campaigns WHERE id=$1 FOR UPDATE", [campaignId]);
    const imports = await client.query("SELECT id,status FROM processing_jobs WHERE campaign_id=$1 AND current_stage='import' ORDER BY created_at DESC LIMIT 1", [campaignId]);
    if (!imports.rows[0] || (imports.rows[0] as { status: string }).status !== "completed") throw new TitleFitQueueError("missing_import", "CSV import must complete before title-fit evaluation.");
    const prompts = await client.query("SELECT id,fit_stage,prompt_text,source_icp_profile_id FROM prompt_versions WHERE campaign_id=$1 AND is_active=true AND fit_stage IN ('company_fit','title_fit')", [campaignId]);
    const companyPrompt = prompts.rows.find((row) => (row as { fit_stage: string }).fit_stage === "company_fit") as { id: string; source_icp_profile_id: string | null } | undefined;
    const titlePrompt = prompts.rows.find((row) => (row as { fit_stage: string }).fit_stage === "title_fit") as { id: string; prompt_text: string; source_icp_profile_id: string | null } | undefined;
    if (!companyPrompt || !titlePrompt || !companyPrompt.source_icp_profile_id || companyPrompt.source_icp_profile_id !== titlePrompt.source_icp_profile_id) throw new TitleFitQueueError("missing_prompts", "Active company-fit and title-fit prompt versions linked to the same ICP are required.");
    const profileResult = await client.query("SELECT id,extracted_criteria,extraction_status FROM icp_profiles WHERE id=$1 AND campaign_id=$2", [companyPrompt.source_icp_profile_id, campaignId]);
    const profile = profileResult.rows[0] as { id: string; extracted_criteria: Record<string, unknown> | null; extraction_status: string } | undefined;
    if (!profile?.extracted_criteria || ["failed", "pending", "processing"].includes(profile.extraction_status)) throw new TitleFitQueueError("missing_icp", "The active title-fit prompt's extracted ICP profile is unavailable.");
    const companyKey = `company-fit:${companyPrompt.id}:${profile.id}`;
    const companyJobs = await client.query("SELECT id,status FROM processing_jobs WHERE campaign_id=$1 AND idempotency_key=$2", [campaignId, companyKey]);
    const companyJob = companyJobs.rows[0] as { id: string; status: string } | undefined;
    if (!companyJob || companyJob.status !== "completed") throw new TitleFitQueueError("missing_company_fit", "Complete company-fit evaluation for the active company prompt and ICP before title-fit evaluation.");
    const icpJson = JSON.stringify(profile.extracted_criteria);
    const eligibleResult = await client.query("SELECT count(*)::int AS count FROM qualification_results WHERE processing_job_id=$1 AND company_fit_status='fit' AND company_fit_icp_profile_id=$2 AND company_prompt_version_id=$3 AND company_fit_icp_snapshot=$4::jsonb AND company_fit_input_fingerprint IS NOT NULL", [companyJob.id, profile.id, companyPrompt.id, icpJson]);
    const eligible = Number((eligibleResult.rows[0] as { count: number }).count);
    if (!eligible) throw new TitleFitQueueError("no_eligible_leads", "No leads have a current company-fit result of fit.");
    const key = titleFitJobKey(titlePrompt.id, profile.id, companyJob.id, profile.extracted_criteria);
    const inserted = await client.query("INSERT INTO processing_jobs (campaign_id,current_stage,total_rows,idempotency_key) VALUES ($1,'title_fit',$2,$3) ON CONFLICT (campaign_id,idempotency_key) DO NOTHING RETURNING *", [campaignId, eligible, key]);
    let job = inserted.rows[0] as Record<string, unknown> | undefined;
    if (!job) {
      const existing = await client.query("SELECT * FROM processing_jobs WHERE campaign_id=$1 AND idempotency_key=$2", [campaignId, key]);
      job = existing.rows[0] as Record<string, unknown> | undefined;
      const status = job?.status as string | undefined;
      if (["queued", "running", "retrying"].includes(status ?? "")) throw new TitleFitQueueError("already_running", "Title-fit evaluation is already queued or running for these prompt and ICP versions.");
      if (status === "completed") throw new TitleFitQueueError("already_completed", "Title-fit evaluation is already complete for these prompt and ICP versions.");
      if (status === "failed") {
        const retried = await client.query("UPDATE processing_jobs SET status='queued',retry_count=0,next_retry_at=NULL,last_error=NULL,locked_by=NULL,locked_until=NULL,completed_at=NULL,current_stage='title_fit',total_rows=$2,processed_rows=0,current_batch=0,updated_at=now() WHERE id=$1 RETURNING *", [(job as { id: string }).id, eligible]);
        job = retried.rows[0] as Record<string, unknown>;
      }
    }
    if (!job) throw new Error("Title-fit job could not be queued.");
    await client.query("UPDATE campaigns SET status='queued',updated_at=now() WHERE id=$1", [campaignId]);
    await client.query("COMMIT");
    return { job, titlePrompt, companyPrompt, profile, companyJob, eligible };
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function getTitleFitJobContext(jobId: string, campaignId: string, titlePromptId: string, icpProfileId: string, companyJobId: string, icpHash: string) {
  const profileResult = await getDatabase().select({ extractedCriteria: icpProfiles.extractedCriteria }).from(icpProfiles).where(eq(icpProfiles.id, icpProfileId)).limit(1);
  const criteria = profileResult[0]?.extractedCriteria;
  if (!criteria) throw new Error("Title-fit job's ICP criteria are unavailable.");
  const result = await getDatabasePool().query("SELECT j.id AS job_id,j.status AS job_status,j.idempotency_key,tp.id AS title_prompt_id,tp.prompt_text AS title_prompt_text,tp.source_icp_profile_id,cp.id AS company_prompt_id,cp.source_icp_profile_id AS company_icp_profile_id,cp.is_active AS company_prompt_active,tp.is_active AS title_prompt_active,cp.prompt_text AS company_prompt_text,icp.extracted_criteria,icp.extraction_status,cj.status AS company_job_status,cj.idempotency_key AS company_job_key FROM processing_jobs j JOIN prompt_versions tp ON tp.id=$3 AND tp.campaign_id=j.campaign_id AND tp.fit_stage='title_fit' JOIN prompt_versions cp ON cp.campaign_id=j.campaign_id AND cp.fit_stage='company_fit' AND cp.is_active=true JOIN icp_profiles icp ON icp.id=$4 AND icp.campaign_id=j.campaign_id JOIN processing_jobs cj ON cj.id=$5 AND cj.campaign_id=j.campaign_id WHERE j.id=$1 AND j.campaign_id=$2 AND j.current_stage='title_fit' AND j.idempotency_key=$6 LIMIT 1", [jobId, campaignId, titlePromptId, icpProfileId, companyJobId, titleFitJobKey(titlePromptId, icpProfileId, companyJobId, criteria)]);
  const row = result.rows[0] as { job_id: string; title_prompt_id: string; title_prompt_text: string; source_icp_profile_id: string; company_prompt_id: string; company_icp_profile_id: string; company_prompt_active: boolean; title_prompt_active: boolean; company_prompt_text: string; extracted_criteria: Record<string, unknown>; extraction_status: string; company_job_status: string; company_job_key: string } | undefined;
  if (!row || !row.company_prompt_active || !row.title_prompt_active || row.source_icp_profile_id !== icpProfileId || row.company_icp_profile_id !== icpProfileId || row.company_job_status !== "completed" || row.company_job_key !== `company-fit:${row.company_prompt_id}:${icpProfileId}` || row.extraction_status === "failed" || !row.extracted_criteria || titleFitIcpHash(row.extracted_criteria) !== icpHash) throw new Error("Title-fit job no longer matches the active prompts, ICP, and completed company-fit run.");
  return { prompt: { id: row.title_prompt_id, promptText: row.title_prompt_text }, companyPrompt: { id: row.company_prompt_id, promptText: row.company_prompt_text }, profile: { id: icpProfileId, extractedCriteria: row.extracted_criteria }, companyJobId };
}

export async function getTitleFitCheckpoint(jobId: string) {
  const [checkpoint] = await getDatabase().select().from(processingCheckpoints).where(and(eq(processingCheckpoints.processingJobId, jobId), eq(processingCheckpoints.stage, "title_fit"))).limit(1);
  return checkpoint ?? null;
}

export async function getEligibleTitleFitLeadBatch(input: { campaignId: string; companyJobId: string; companyPromptId: string; icpProfileId: string; afterRow: number; afterLeadId: string; limit: number }) {
  const profile = await getDatabase().select({ extractedCriteria: icpProfiles.extractedCriteria }).from(icpProfiles).where(eq(icpProfiles.id, input.icpProfileId)).limit(1);
  const result = await getDatabasePool().query("SELECT l.id,l.source_row_number,l.raw_data,r.company_prompt_version_id,r.company_fit_icp_profile_id,r.company_fit_icp_snapshot,r.company_fit_input_fingerprint,r.company_fit_reason,r.company_fit_confidence,r.company_fit_evidence,r.company_fit_missing_information,r.company_fit_metadata,r.provider_name,r.model_name FROM qualification_results r JOIN leads l ON l.id=r.lead_id WHERE r.processing_job_id=$1 AND l.campaign_id=$2 AND l.ingestion_status='accepted' AND r.company_fit_status='fit' AND r.company_prompt_version_id=$3 AND r.company_fit_icp_profile_id=$4 AND r.company_fit_icp_snapshot=$5::jsonb AND r.company_fit_input_fingerprint IS NOT NULL AND (l.source_row_number>$6 OR (l.source_row_number=$6 AND l.id>$7)) ORDER BY l.source_row_number,l.id LIMIT $8", [input.companyJobId, input.campaignId, input.companyPromptId, input.icpProfileId, JSON.stringify(profile[0]?.extractedCriteria ?? {}), input.afterRow, input.afterLeadId, input.limit]);
  return result.rows as Array<{ id: string; source_row_number: number; raw_data: Record<string, unknown>; company_prompt_version_id: string; company_fit_icp_profile_id: string; company_fit_icp_snapshot: Record<string, unknown>; company_fit_input_fingerprint: string; company_fit_reason: string; company_fit_confidence: number | null; company_fit_evidence: Array<{ field: string; value: string; relevance: string }> | null; company_fit_missing_information: string[] | null; company_fit_metadata: Record<string, unknown> | null; provider_name: string | null; model_name: string | null }>;
}

export async function countEligibleTitleFitLeads(campaignId: string, companyJobId: string, companyPromptId: string, icpProfileId: string) {
  const profile = await getDatabase().select({ extractedCriteria: icpProfiles.extractedCriteria }).from(icpProfiles).where(eq(icpProfiles.id, icpProfileId)).limit(1);
  const result = await getDatabasePool().query("SELECT count(*)::int AS count FROM qualification_results r JOIN leads l ON l.id=r.lead_id WHERE r.processing_job_id=$1 AND l.campaign_id=$2 AND l.ingestion_status='accepted' AND r.company_fit_status='fit' AND r.company_prompt_version_id=$3 AND r.company_fit_icp_profile_id=$4 AND r.company_fit_icp_snapshot=$5::jsonb AND r.company_fit_input_fingerprint IS NOT NULL", [companyJobId, campaignId, companyPromptId, icpProfileId, JSON.stringify(profile[0]?.extractedCriteria ?? {})]);
  return Number((result.rows[0] as { count: number }).count);
}

export async function findTitleFitCache(campaignId: string, fingerprints: string[]) {
  if (!fingerprints.length) return [];
  const result = await getDatabasePool().query("SELECT input_fingerprint,processing_job_id,person_input,icp_snapshot,status,explanation,evidence,missing_information,confidence,provider_name,model_name,llm_call FROM title_fit_cache WHERE campaign_id=$1 AND input_fingerprint=ANY($2::text[])", [campaignId, fingerprints]);
  return result.rows as Array<{ input_fingerprint: string; processing_job_id: string; person_input: Record<string, string>; icp_snapshot: Record<string, unknown>; status: "fit" | "no_fit" | "needs_review" | "error"; explanation: string; evidence: Array<{ text: string; source: string }>; missing_information: string[]; confidence: number; provider_name: string; model_name: string; llm_call: boolean }>;
}

export type TitleFitEvaluationWrite = { inputFingerprint: string; personInput: Record<string, string>; icpSnapshot: Record<string, unknown>; status: "fit" | "no_fit" | "needs_review" | "error"; explanation: string; evidence: Array<{ text: string; source: string }>; missingInformation: string[]; confidence: number; providerName: string; modelName: string; llmCall: boolean };
export type TitleFitLeadWrite = { id: string; sourceRowNumber: number; companyPromptVersionId: string; icpProfileId: string; icpSnapshot: Record<string, unknown>; companyFitFingerprint: string; companyFitReason: string; companyFitConfidence: number | null; companyFitEvidence: Array<{ field: string; value: string; relevance: string }>; companyFitMissingInformation: string[]; companyFitMetadata: Record<string, unknown>; companyProviderName: string | null; companyModelName: string | null; titleFingerprint: string; cacheReused: boolean; llmCall: boolean; error?: string };

export function reconcileTitleFitCounters(input: { eligible: number; fit: number; noFit: number; needsReview: number; failed: number; llmCalls: number; cachedReused: number; uniqueInputs: number }) {
  const processed = input.fit + input.noFit + input.needsReview + input.failed;
  if (processed > input.eligible) throw new Error("Title-fit result counts exceed the eligible-lead count.");
  if ([input.fit, input.noFit, input.needsReview, input.failed, input.llmCalls, input.cachedReused, input.uniqueInputs].some((value) => value < 0)) throw new Error("Title-fit counters cannot be negative.");
  return { eligibleTitleFitLeads: input.eligible, processed, titleFit: input.fit, titleNoFit: input.noFit, titleNeedsReview: input.needsReview, pendingTitleFit: input.eligible - processed, failedTitleFit: input.failed, llmCalls: input.llmCalls, cachedEvaluationsReused: input.cachedReused, uniqueTitleInputs: input.uniqueInputs };
}

async function insertTitleCacheRows(client: { query(text: string, values?: unknown[]): Promise<{ rows: unknown[]; rowCount: number | null }> }, input: { jobId: string; campaignId: string; titlePromptId: string; icpProfileId: string; evaluations: TitleFitEvaluationWrite[] }) {
  for (const item of input.evaluations) await client.query("INSERT INTO title_fit_cache (campaign_id,processing_job_id,input_fingerprint,prompt_version_id,icp_profile_id,icp_snapshot,person_input,status,explanation,evidence,missing_information,confidence,provider_name,model_name,llm_call) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,$15) ON CONFLICT (campaign_id,input_fingerprint) DO NOTHING", [input.campaignId, input.jobId, item.inputFingerprint, input.titlePromptId, input.icpProfileId, JSON.stringify(item.icpSnapshot), JSON.stringify(item.personInput), item.status, item.explanation, JSON.stringify(item.evidence), JSON.stringify(item.missingInformation), Math.round(item.confidence * 100), item.providerName, item.modelName, item.llmCall]);
}

async function assertCurrentTitleFitContext(client: { query(text: string, values?: unknown[]): Promise<{ rows: unknown[]; rowCount: number | null }> }, input: { jobId: string; campaignId: string; titlePromptId: string; companyPromptId: string; icpProfileId: string; companyJobId: string; icpSnapshot: Record<string, unknown> }) {
  await client.query("SELECT id FROM campaigns WHERE id=$1 FOR UPDATE", [input.campaignId]);
  const result = await client.query("SELECT j.id FROM processing_jobs j JOIN prompt_versions tp ON tp.id=$3 AND tp.campaign_id=$2 AND tp.fit_stage='title_fit' AND tp.is_active=true AND tp.source_icp_profile_id=$5 JOIN prompt_versions cp ON cp.id=$4 AND cp.campaign_id=$2 AND cp.fit_stage='company_fit' AND cp.is_active=true AND cp.source_icp_profile_id=$5 JOIN icp_profiles icp ON icp.id=$5 AND icp.campaign_id=$2 AND icp.extracted_criteria=$8::jsonb AND icp.extraction_status IN ('completed','needs_review') JOIN processing_jobs cj ON cj.id=$6 AND cj.campaign_id=$2 AND cj.status='completed' AND cj.idempotency_key=('company-fit:'||$4||':'||$5) WHERE j.id=$1 AND j.campaign_id=$2 AND j.current_stage='title_fit' AND j.idempotency_key=$7", [input.jobId, input.campaignId, input.titlePromptId, input.companyPromptId, input.icpProfileId, input.companyJobId, titleFitJobKey(input.titlePromptId, input.icpProfileId, input.companyJobId, input.icpSnapshot), JSON.stringify(input.icpSnapshot)]);
  if (result.rowCount !== 1) throw new Error("Title-fit job became outdated before its results could be committed.");
}

export async function persistTitleFitCaches(input: { jobId: string; campaignId: string; workerId: string; titlePromptId: string; companyPromptId: string; icpProfileId: string; companyJobId: string; icpSnapshot: Record<string, unknown>; evaluations: TitleFitEvaluationWrite[]; actualLlmCalls: number }) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const lease = await client.query("SELECT id FROM processing_jobs WHERE id=$1 AND locked_by=$2 AND status='running' AND locked_until>now() FOR UPDATE", [input.jobId, input.workerId]);
    if (lease.rowCount !== 1) throw new Error("Title-fit processing lease was lost.");
    await assertCurrentTitleFitContext(client, input);
    await insertTitleCacheRows(client, input);
    const checkpoint = await client.query("SELECT checkpoint_data,last_processed_row,last_committed_batch FROM processing_checkpoints WHERE processing_job_id=$1 AND stage='title_fit' FOR UPDATE", [input.jobId]);
    const existing = checkpoint.rows[0] as { checkpoint_data: Record<string, unknown>; last_processed_row: number | null; last_committed_batch: number } | undefined;
    const data = { ...(existing?.checkpoint_data ?? {}), llmCalls: Number(existing?.checkpoint_data?.llmCalls ?? 0) + input.actualLlmCalls };
    await client.query("INSERT INTO processing_checkpoints (processing_job_id,stage,last_processed_row,last_committed_batch,checkpoint_data,updated_at) VALUES ($1,'title_fit',$2,$3,$4::jsonb,now()) ON CONFLICT (processing_job_id,stage) DO UPDATE SET checkpoint_data=EXCLUDED.checkpoint_data,updated_at=now()", [input.jobId, existing?.last_processed_row ?? null, existing?.last_committed_batch ?? 0, JSON.stringify(data)]);
    await client.query("UPDATE processing_jobs SET locked_until=now()+(180*interval '1 second'),heartbeat_at=now(),updated_at=now() WHERE id=$1", [input.jobId]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function persistTitleFitBatch(input: { jobId: string; campaignId: string; workerId: string; titlePromptId: string; companyPromptId: string; icpProfileId: string; companyJobId: string; icpSnapshot: Record<string, unknown>; lastProcessedRow: number; lastProcessedLeadId: string; batchNumber: number; eligibleCount: number; leads: TitleFitLeadWrite[]; evaluations: TitleFitEvaluationWrite[]; errors: Array<{ leadId: string; sourceRowNumber: number; message: string }>; actualLlmCalls: number }) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const lease = await client.query("SELECT id FROM processing_jobs WHERE id=$1 AND locked_by=$2 AND status='running' AND locked_until>now() FOR UPDATE", [input.jobId, input.workerId]);
    if (lease.rowCount !== 1) throw new Error("Title-fit processing lease was lost.");
    await assertCurrentTitleFitContext(client, input);
    await insertTitleCacheRows(client, input);
    const checkpointResult = await client.query("SELECT checkpoint_data FROM processing_checkpoints WHERE processing_job_id=$1 AND stage='title_fit' FOR UPDATE", [input.jobId]);
    const previousCheckpoint = checkpointResult.rows[0] as { checkpoint_data: Record<string, unknown> } | undefined;
    const actualCallsSoFar = Number(previousCheckpoint?.checkpoint_data?.llmCalls ?? 0) + input.actualLlmCalls;
    for (const lead of input.leads) {
      const cacheResult = await client.query("SELECT status,explanation,evidence,missing_information,confidence,provider_name,model_name,icp_snapshot,llm_call FROM title_fit_cache WHERE campaign_id=$1 AND input_fingerprint=$2", [input.campaignId, lead.titleFingerprint]);
      const cache = cacheResult.rows[0] as { status: string; explanation: string; evidence: unknown; missing_information: unknown; confidence: number; provider_name: string; model_name: string; icp_snapshot: unknown; llm_call: boolean } | undefined;
      const titleStatus = lead.error ? "error" : cache?.status ?? "error";
      const titleReason = lead.error ?? cache?.explanation ?? "Evaluation result is unavailable.";
      const titleConfidence = lead.error ? null : cache?.confidence ?? null;
      const metadata = { inputFingerprint: lead.titleFingerprint, cacheReused: lead.cacheReused, llmCall: lead.llmCall, evaluatorVersion: "title-fit-v1", companyJobId: input.companyJobId };
      await client.query("INSERT INTO qualification_results (lead_id,processing_job_id,company_prompt_version_id,company_fit_status,company_fit_reason,company_fit_confidence,company_fit_icp_profile_id,company_fit_icp_snapshot,company_fit_evidence,company_fit_missing_information,company_fit_input_fingerprint,company_fit_metadata,title_prompt_version_id,title_fit_status,title_fit_reason,title_fit_confidence,title_fit_icp_profile_id,title_fit_icp_snapshot,title_fit_evidence,title_fit_missing_information,title_fit_input_fingerprint,title_fit_metadata,provider_name,model_name,evaluated_at) VALUES ($1,$2,$3,'fit',$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10,$11::jsonb,$12,$13::fit_evaluation_status,$14,$15,$16,$17::jsonb,$18::jsonb,$19::jsonb,$20,$21::jsonb,$22,$23,now()) ON CONFLICT (lead_id,processing_job_id) DO UPDATE SET company_prompt_version_id=EXCLUDED.company_prompt_version_id,company_fit_status='fit',company_fit_reason=EXCLUDED.company_fit_reason,company_fit_confidence=EXCLUDED.company_fit_confidence,company_fit_icp_profile_id=EXCLUDED.company_fit_icp_profile_id,company_fit_icp_snapshot=EXCLUDED.company_fit_icp_snapshot,company_fit_evidence=EXCLUDED.company_fit_evidence,company_fit_missing_information=EXCLUDED.company_fit_missing_information,company_fit_input_fingerprint=EXCLUDED.company_fit_input_fingerprint,company_fit_metadata=EXCLUDED.company_fit_metadata,title_prompt_version_id=EXCLUDED.title_prompt_version_id,title_fit_status=EXCLUDED.title_fit_status,title_fit_reason=EXCLUDED.title_fit_reason,title_fit_confidence=EXCLUDED.title_fit_confidence,title_fit_icp_profile_id=EXCLUDED.title_fit_icp_profile_id,title_fit_icp_snapshot=EXCLUDED.title_fit_icp_snapshot,title_fit_evidence=EXCLUDED.title_fit_evidence,title_fit_missing_information=EXCLUDED.title_fit_missing_information,title_fit_input_fingerprint=EXCLUDED.title_fit_input_fingerprint,title_fit_metadata=EXCLUDED.title_fit_metadata,provider_name=EXCLUDED.provider_name,model_name=EXCLUDED.model_name,evaluated_at=now(),updated_at=now()", [lead.id, input.jobId, lead.companyPromptVersionId, lead.companyFitReason, lead.companyFitConfidence, lead.icpProfileId, JSON.stringify(lead.icpSnapshot), JSON.stringify(lead.companyFitEvidence), JSON.stringify(lead.companyFitMissingInformation), lead.companyFitFingerprint, JSON.stringify(lead.companyFitMetadata), input.titlePromptId, titleStatus, titleReason, titleConfidence, input.icpProfileId, JSON.stringify(cache?.icp_snapshot ?? lead.icpSnapshot), JSON.stringify(cache?.evidence ?? []), JSON.stringify(cache?.missing_information ?? []), lead.titleFingerprint, JSON.stringify(metadata), cache?.provider_name ?? lead.companyProviderName ?? "unknown", cache?.model_name ?? lead.companyModelName ?? "unknown"]);
    }
    for (const item of input.errors) await client.query("INSERT INTO processing_errors (campaign_id,processing_job_id,lead_id,source_row_number,stage,error_type,error_message,is_retryable) VALUES ($1,$2,$3,$4,'title_fit','title_fit_permanent_failure',$5,false) ON CONFLICT (processing_job_id,stage,source_row_number,error_type) WHERE source_row_number IS NOT NULL DO UPDATE SET error_message=EXCLUDED.error_message,created_at=now()", [input.campaignId, input.jobId, item.leadId, item.sourceRowNumber, item.message]);
    const aggregateResult = await client.query("SELECT count(*)::int AS processed,count(*) FILTER (WHERE title_fit_status='fit')::int AS fit,count(*) FILTER (WHERE title_fit_status='no_fit')::int AS no_fit,count(*) FILTER (WHERE title_fit_status='needs_review')::int AS needs_review,count(*) FILTER (WHERE title_fit_status='error')::int AS failed,count(*) FILTER (WHERE COALESCE((title_fit_metadata->>'cacheReused')::boolean,false))::int AS reused,count(*) FILTER (WHERE COALESCE((title_fit_metadata->>'llmCall')::boolean,false))::int AS llm_calls,count(DISTINCT title_fit_input_fingerprint)::int AS unique_inputs FROM qualification_results WHERE processing_job_id=$1", [input.jobId]);
    const totals = aggregateResult.rows[0] as { processed: number; fit: number; no_fit: number; needs_review: number; failed: number; reused: number; llm_calls: number; unique_inputs: number };
    const counters = reconcileTitleFitCounters({ eligible: input.eligibleCount, fit: Number(totals.fit), noFit: Number(totals.no_fit), needsReview: Number(totals.needs_review), failed: Number(totals.failed), llmCalls: actualCallsSoFar, cachedReused: Number(totals.reused), uniqueInputs: Number(totals.unique_inputs) });
    if (counters.processed !== Number(totals.processed)) throw new Error("Title-fit result counters do not reconcile with the persisted result rows.");
    await client.query("INSERT INTO processing_checkpoints (processing_job_id,stage,last_processed_row,last_committed_batch,checkpoint_data,updated_at) VALUES ($1,'title_fit',$2,$3,$4::jsonb,now()) ON CONFLICT (processing_job_id,stage) DO UPDATE SET last_processed_row=EXCLUDED.last_processed_row,last_committed_batch=EXCLUDED.last_committed_batch,checkpoint_data=EXCLUDED.checkpoint_data,updated_at=now()", [input.jobId, input.lastProcessedRow, input.batchNumber, JSON.stringify({ ...counters, lastProcessedLeadId: input.lastProcessedLeadId })]);
    await client.query("UPDATE processing_jobs SET current_stage='title_fit',total_rows=$2,processed_rows=$3,current_batch=$4,locked_until=now()+(180*interval '1 second'),heartbeat_at=now(),updated_at=now() WHERE id=$1", [input.jobId, input.eligibleCount, counters.processed, input.batchNumber]);
    await client.query("COMMIT");
    return counters;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function completeTitleFitJob(jobId: string, campaignId: string, workerId: string) {
  const result = await getDatabase().update(processingJobs).set({ status: "completed", lockedBy: null, lockedUntil: null, heartbeatAt: new Date(), completedAt: new Date(), lastError: null, updatedAt: new Date() }).where(and(eq(processingJobs.id, jobId), eq(processingJobs.campaignId, campaignId), eq(processingJobs.lockedBy, workerId), eq(processingJobs.status, "running"))).returning({ id: processingJobs.id });
  if (!result.length) throw new Error("Title-fit processing lease was lost.");
  await getDatabase().update(campaigns).set({ status: "ready", updatedAt: new Date() }).where(eq(campaigns.id, campaignId));
}

export async function failTitleFitJob(jobId: string, campaignId: string, workerId: string, message: string, retryable: boolean) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const update = await client.query("UPDATE processing_jobs SET retry_count=LEAST(retry_count+1,max_retries),status=CASE WHEN NOT $4 OR retry_count+1>=max_retries THEN 'failed'::processing_job_status ELSE 'retrying'::processing_job_status END,last_error=$3,next_retry_at=CASE WHEN NOT $4 OR retry_count+1>=max_retries THEN NULL ELSE now()+(LEAST(60,CAST(POWER(2,retry_count) AS int))*interval '1 second') END,locked_by=NULL,locked_until=NULL,updated_at=now() WHERE id=$1 AND locked_by=$2 AND status='running' RETURNING status", [jobId, workerId, message, retryable]);
    const status = (update.rows[0] as { status: string } | undefined)?.status;
    if (!status) { await client.query("ROLLBACK"); return; }
    await client.query("INSERT INTO processing_errors (campaign_id,processing_job_id,stage,error_type,error_message,is_retryable) VALUES ($1,$2,'title_fit','title_fit_job_failure',$3,$4) ON CONFLICT (processing_job_id,stage,error_type) WHERE source_row_number IS NULL DO UPDATE SET error_message=EXCLUDED.error_message,is_retryable=EXCLUDED.is_retryable,created_at=now()", [campaignId, jobId, message, retryable]);
    await client.query("UPDATE campaigns SET status=$2::campaign_status,updated_at=now() WHERE id=$1", [campaignId, status === "failed" ? "failed" : "queued"]);
    await client.query("COMMIT");
    return status;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function getTitleFitMetrics(campaignId: string) {
  const [titleJob] = await getDatabase().select().from(processingJobs).where(and(eq(processingJobs.campaignId, campaignId), eq(processingJobs.currentStage, "title_fit"))).orderBy(desc(processingJobs.createdAt)).limit(1);
  const active = await getDatabasePool().query("SELECT cp.id AS company_prompt_id,tp.id AS title_prompt_id,cp.source_icp_profile_id AS icp_profile_id,icp.extracted_criteria,cj.id AS company_job_id,cj.status AS company_job_status FROM prompt_versions cp JOIN prompt_versions tp ON tp.campaign_id=cp.campaign_id AND tp.fit_stage='title_fit' AND tp.is_active=true AND tp.source_icp_profile_id=cp.source_icp_profile_id JOIN icp_profiles icp ON icp.id=cp.source_icp_profile_id AND icp.extraction_status IN ('completed','needs_review') JOIN processing_jobs cj ON cj.campaign_id=cp.campaign_id AND cj.idempotency_key=('company-fit:'||cp.id||':'||cp.source_icp_profile_id) WHERE cp.campaign_id=$1 AND cp.fit_stage='company_fit' AND cp.is_active=true LIMIT 1", [campaignId]);
  const context = active.rows[0] as { company_prompt_id: string; title_prompt_id: string; icp_profile_id: string; extracted_criteria: Record<string, unknown>; company_job_id: string; company_job_status: string } | undefined;
  const eligible = context?.company_job_status === "completed" ? await countEligibleTitleFitLeads(campaignId, context.company_job_id, context.company_prompt_id, context.icp_profile_id) : 0;
  const totalCompanyFit = context?.company_job_status === "completed" ? eligible : 0;
  const currentKey = context ? titleFitJobKey(context.title_prompt_id, context.icp_profile_id, context.company_job_id, context.extracted_criteria) : null;
  const checkpoint = titleJob ? await getDatabase().select().from(processingCheckpoints).where(and(eq(processingCheckpoints.processingJobId, titleJob.id), eq(processingCheckpoints.stage, "title_fit"))).limit(1).then((rows) => rows[0]) : null;
  const errors = titleJob ? await getDatabase().select({ sourceRowNumber: processingErrors.sourceRowNumber, errorType: processingErrors.errorType, errorMessage: processingErrors.errorMessage, isRetryable: processingErrors.isRetryable, createdAt: processingErrors.createdAt }).from(processingErrors).where(eq(processingErrors.processingJobId, titleJob.id)).orderBy(desc(processingErrors.createdAt)).limit(50) : [];
  const isCurrent = Boolean(titleJob && titleJob.idempotencyKey === currentKey && context?.company_job_status === "completed");
  const counters = { totalCompanyFitLeads: totalCompanyFit, eligibleTitleFitLeads: eligible, titleFit: 0, titleNoFit: 0, titleNeedsReview: 0, pendingTitleFit: eligible, failedTitleFit: 0, processingTitleFit: isCurrent && titleJob?.status === "running" ? 1 : 0, llmCalls: 0, cachedEvaluationsReused: 0, uniqueTitleInputs: 0, ...(isCurrent ? checkpoint?.checkpointData ?? {} : {}) };
  return { job: titleJob ?? null, counters, errors, isCurrent };
}

export async function listTitleFitResults(campaignId: string, limit: number, offset: number) {
  const [job] = await getDatabase().select().from(processingJobs).where(and(eq(processingJobs.campaignId, campaignId), eq(processingJobs.currentStage, "title_fit"))).orderBy(desc(processingJobs.createdAt)).limit(1);
  if (!job) return { job: null, rows: [] };
  const result = await getDatabasePool().query("SELECT r.lead_id,r.title_fit_status,r.title_fit_reason,r.title_fit_confidence,r.title_fit_evidence,r.title_fit_missing_information,r.title_fit_input_fingerprint,r.title_prompt_version_id,r.title_fit_icp_profile_id,r.provider_name,r.model_name,r.evaluated_at,l.source_row_number,l.raw_data->>'Title' AS job_title,l.raw_data->>'Seniority' AS seniority,l.raw_data->>'Department' AS department FROM qualification_results r JOIN leads l ON l.id=r.lead_id WHERE r.processing_job_id=$1 AND r.title_fit_status IS NOT NULL ORDER BY l.source_row_number,l.id LIMIT $2 OFFSET $3", [job.id, limit, offset]);
  return { job, rows: result.rows };
}

export async function getLeadTitleFitResult(campaignId: string, leadId: string) {
  const result = await getDatabasePool().query("SELECT r.lead_id,r.title_fit_status,r.title_fit_reason,r.title_fit_confidence,r.title_fit_evidence,r.title_fit_missing_information,r.title_fit_input_fingerprint,r.title_prompt_version_id,r.title_fit_icp_profile_id,r.title_fit_icp_snapshot,r.provider_name,r.model_name,r.evaluated_at,l.raw_data->>'Title' AS job_title,l.raw_data->>'Seniority' AS seniority,l.raw_data->>'Department' AS department FROM qualification_results r JOIN leads l ON l.id=r.lead_id JOIN processing_jobs j ON j.id=r.processing_job_id WHERE l.campaign_id=$1 AND l.id=$2 AND j.current_stage='title_fit' AND r.title_fit_status IS NOT NULL ORDER BY j.created_at DESC LIMIT 1", [campaignId, leadId]);
  return result.rows[0] ?? null;
}
