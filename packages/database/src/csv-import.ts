import { and, eq } from "drizzle-orm";
import { getDatabase, getDatabasePool } from "./connection.js";
import { campaigns, campaignFiles, processingJobs, type ProcessingCheckpoint } from "./schema/tables.js";

export type ImportCounters = {
  totalDataRowsEncountered: number;
  blankEmailRows: number;
  malformedEmailRows: number;
  duplicateEmailRows: number;
  malformedCsvRows: number;
  validUniqueEmailRowsRetained: number;
  rowsSuccessfullyPersisted: number;
  rowsNeedingReview: number;
};

export type CsvLeadWrite = {
  campaignId: string;
  sourceFileId: string;
  sourceRowNumber: number;
  rawData: Record<string, unknown>;
  originalFirstName: string | null;
  originalLastName: string | null;
  originalFullName: string | null;
  originalTitle: string | null;
  originalCompanyName: string | null;
  originalEmail: string | null;
  normalizedEmail: string | null;
  emailDomain: string | null;
  ingestionStatus: "accepted" | "dropped" | "error";
  dropReason: string | null;
};

export type CsvImportErrorWrite = { sourceRowNumber: number; errorType: string; errorMessage: string };

export async function enqueueCsvImport(campaignId: string, sourceFileId: string) {
  const db = getDatabase();
  const [file] = await db.select().from(campaignFiles).where(and(eq(campaignFiles.id, sourceFileId), eq(campaignFiles.campaignId, campaignId), eq(campaignFiles.fileType, "csv"), eq(campaignFiles.uploadStatus, "uploaded"))).limit(1);
  if (!file) throw new Error("An uploaded leads CSV is required before import can be queued.");
  const idempotencyKey = `csv-import:${sourceFileId}`;
  const [inserted] = await db.insert(processingJobs).values({ campaignId, currentStage: "import", idempotencyKey }).onConflictDoNothing({ target: [processingJobs.campaignId, processingJobs.idempotencyKey] }).returning();
  let [job] = inserted ? [inserted] : await db.select().from(processingJobs).where(and(eq(processingJobs.campaignId, campaignId), eq(processingJobs.idempotencyKey, idempotencyKey))).limit(1);
  if (job?.status === "failed") {
    [job] = await db.update(processingJobs).set({ status: "queued", retryCount: 0, nextRetryAt: null, lastError: null, lockedBy: null, lockedUntil: null, completedAt: null, currentStage: "import", updatedAt: new Date() }).where(eq(processingJobs.id, job.id)).returning();
  }
  const campaignStatus = job?.status === "completed" ? "ready" : job?.status === "failed" ? "failed" : job?.status === "running" ? "processing" : "queued";
  await db.update(campaigns).set({ status: campaignStatus, updatedAt: new Date() }).where(eq(campaigns.id, campaignId));
  return job;
}

export async function getCsvImportSource(campaignId: string, sourceFileId: string) {
  const [file] = await getDatabase().select().from(campaignFiles).where(and(eq(campaignFiles.id, sourceFileId), eq(campaignFiles.campaignId, campaignId), eq(campaignFiles.fileType, "csv"), eq(campaignFiles.uploadStatus, "uploaded"))).limit(1);
  return file ?? null;
}

export async function getCsvImportCheckpoint(jobId: string): Promise<Pick<ProcessingCheckpoint, "lastProcessedRow" | "lastCommittedBatch" | "checkpointData"> | null> {
  const result = await getDatabasePool().query("SELECT last_processed_row, last_committed_batch, checkpoint_data FROM processing_checkpoints WHERE processing_job_id = $1 AND stage = 'import' LIMIT 1", [jobId]);
  const row = result.rows[0] as { last_processed_row: number | null; last_committed_batch: number; checkpoint_data: ImportCounters } | undefined;
  return row ? { lastProcessedRow: row.last_processed_row, lastCommittedBatch: row.last_committed_batch, checkpointData: row.checkpoint_data } : null;
}

export async function getAcceptedCsvEmails(campaignId: string, sourceFileId: string, throughRow: number) {
  if (throughRow < 1) return [];
  const result = await getDatabasePool().query("SELECT normalized_email, source_row_number FROM leads WHERE campaign_id = $1 AND source_file_id = $2 AND ingestion_status = 'accepted' AND normalized_email IS NOT NULL AND source_row_number <= $3", [campaignId, sourceFileId, throughRow]);
  return (result.rows as Array<{ normalized_email: string; source_row_number: number }>).map((row) => ({ email: row.normalized_email, sourceRowNumber: row.source_row_number }));
}

export async function persistCsvImportBatch(input: {
  jobId: string; campaignId: string; sourceFileId: string; workerId: string; leaseSeconds: number; rows: CsvLeadWrite[]; errors: CsvImportErrorWrite[];
  counters: ImportCounters; lastProcessedRow: number; batchNumber: number; final?: boolean;
}) {
  const pool = getDatabasePool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const lease = await client.query("SELECT id FROM processing_jobs WHERE id = $1 AND locked_by = $2 AND status = 'running' AND locked_until > now() FOR UPDATE", [input.jobId, input.workerId]);
    if (lease.rowCount !== 1) throw new Error("CSV import lease was lost.");
    if (input.rows.length) {
      const columns = ["campaign_id", "source_file_id", "source_row_number", "raw_data", "original_first_name", "original_last_name", "original_full_name", "original_title", "original_company_name", "original_email", "normalized_email", "email_domain", "ingestion_status", "drop_reason"];
      const values: unknown[] = [];
      const tuples = input.rows.map((row) => {
        const record = [row.campaignId, row.sourceFileId, row.sourceRowNumber, JSON.stringify(row.rawData), row.originalFirstName, row.originalLastName, row.originalFullName, row.originalTitle, row.originalCompanyName, row.originalEmail, row.normalizedEmail, row.emailDomain, row.ingestionStatus, row.dropReason];
        const placeholders = record.map((value) => { values.push(value); return `$${values.length}`; });
        return `(${placeholders.join(",")})`;
      });
      await client.query(`INSERT INTO leads (${columns.join(",")}) VALUES ${tuples.join(",")} ON CONFLICT ON CONSTRAINT leads_campaign_file_row_unique DO UPDATE SET raw_data = EXCLUDED.raw_data, original_first_name = EXCLUDED.original_first_name, original_last_name = EXCLUDED.original_last_name, original_full_name = EXCLUDED.original_full_name, original_title = EXCLUDED.original_title, original_company_name = EXCLUDED.original_company_name, original_email = EXCLUDED.original_email, normalized_email = EXCLUDED.normalized_email, email_domain = EXCLUDED.email_domain, ingestion_status = EXCLUDED.ingestion_status, drop_reason = EXCLUDED.drop_reason, updated_at = now()`, values);
    }
    if (input.errors.length) {
      const values: unknown[] = [];
      const tuples = input.errors.map((error) => {
        const record = [input.campaignId, input.jobId, error.sourceRowNumber, error.errorType, error.errorMessage];
        const placeholders = record.map((value) => { values.push(value); return `$${values.length}`; });
        return `(${placeholders.join(",")},'import')`;
      });
      await client.query(`INSERT INTO processing_errors (campaign_id, processing_job_id, source_row_number, error_type, error_message, stage) VALUES ${tuples.join(",")} ON CONFLICT (processing_job_id, stage, source_row_number, error_type) WHERE source_row_number IS NOT NULL DO UPDATE SET error_message = EXCLUDED.error_message`, values);
    }
    await client.query(`INSERT INTO processing_checkpoints (processing_job_id, stage, last_processed_row, last_committed_batch, checkpoint_data, updated_at) VALUES ($1, 'import', $2, $3, $4::jsonb, now()) ON CONFLICT (processing_job_id, stage) DO UPDATE SET last_processed_row = EXCLUDED.last_processed_row, last_committed_batch = EXCLUDED.last_committed_batch, checkpoint_data = EXCLUDED.checkpoint_data, updated_at = now()`, [input.jobId, input.lastProcessedRow, input.batchNumber, JSON.stringify(input.counters)]);
    await client.query("UPDATE processing_jobs SET current_stage = 'import', processed_rows = $2, current_batch = $3, total_rows = CASE WHEN $4 THEN $2 ELSE NULL END, locked_until = now() + ($5 * interval '1 second'), heartbeat_at = now(), updated_at = now() WHERE id = $1", [input.jobId, input.counters.totalDataRowsEncountered, input.batchNumber, Boolean(input.final), input.leaseSeconds]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); }
}

export async function setCsvJobRunning(jobId: string, campaignId: string, workerId: string) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    await client.query("UPDATE campaigns SET status = 'processing', updated_at = now() WHERE id = $1", [campaignId]);
    const updated = await client.query("UPDATE processing_jobs SET current_stage = 'import', updated_at = now() WHERE id = $1 AND locked_by = $2 AND status = 'running'", [jobId, workerId]);
    if (updated.rowCount !== 1) throw new Error("CSV import lease was lost.");
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function renewProcessingJobLease(jobId: string, workerId: string, leaseSeconds: number) {
  const result = await getDatabasePool().query("UPDATE processing_jobs SET locked_until = now() + ($3 * interval '1 second'), heartbeat_at = now(), updated_at = now() WHERE id = $1 AND locked_by = $2 AND status = 'running'", [jobId, workerId, leaseSeconds]);
  return (result.rowCount ?? 0) === 1;
}

export async function completeCsvImport(jobId: string, campaignId: string, workerId: string, totalRows: number) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const updated = await client.query("UPDATE processing_jobs SET status = 'completed', current_stage = 'import', total_rows = $2, processed_rows = $2, locked_by = NULL, locked_until = NULL, heartbeat_at = now(), last_error = NULL, completed_at = now(), updated_at = now() WHERE id = $1 AND locked_by = $3 AND status = 'running'", [jobId, totalRows, workerId]);
    if (updated.rowCount !== 1) throw new Error("CSV import lease was lost.");
    await client.query("UPDATE campaigns SET status = 'ready', updated_at = now() WHERE id = $1", [campaignId]);
    await client.query("COMMIT");
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}

export async function failCsvImport(jobId: string, campaignId: string, workerId: string, message: string, retryable: boolean) {
  const client = await getDatabasePool().connect();
  try {
    await client.query("BEGIN");
    const result = await client.query("UPDATE processing_jobs SET retry_count = LEAST(retry_count + 1, max_retries), status = CASE WHEN NOT $4 OR retry_count + 1 >= max_retries THEN 'failed'::processing_job_status ELSE 'retrying'::processing_job_status END, last_error = $3, next_retry_at = CASE WHEN NOT $4 OR retry_count + 1 >= max_retries THEN NULL ELSE now() + (LEAST(60, CAST(POWER(2, retry_count) AS int)) * interval '1 second') END, locked_by = NULL, locked_until = NULL, updated_at = now() WHERE id = $1 AND locked_by = $2 AND status = 'running' RETURNING status", [jobId, workerId, message, retryable]);
    const status = result.rows[0]?.status as "failed" | "retrying" | undefined;
    if (!status) { await client.query("ROLLBACK"); return undefined; }
    await client.query("INSERT INTO processing_errors (campaign_id, processing_job_id, stage, error_type, error_message, is_retryable) VALUES ($1, $2, 'import', 'csv_import_failure', $3, $4)", [campaignId, jobId, message, retryable]);
    await client.query("UPDATE campaigns SET status = $2::campaign_status, updated_at = now() WHERE id = $1", [campaignId, status === "failed" ? "failed" : "queued"]);
    await client.query("COMMIT");
    return status;
  } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
  finally { client.release(); }
}
