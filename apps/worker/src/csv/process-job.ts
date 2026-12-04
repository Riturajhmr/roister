import { CsvImportError, importCsv } from "./importer.js";
import { createCsvDatabaseRepository, completeCsvImport, failCsvImport, getCsvImportSource, renewProcessingJobLease, setCsvJobRunning } from "./database-repository.js";
import { createS3Storage, getStorageConfig } from "@roister/storage";

export const CSV_IMPORT_LEASE_SECONDS = 90;
type ClaimedJob = { id: string; campaign_id: string; idempotency_key: string };

function sourceFileIdFor(job: ClaimedJob) {
  const match = /^csv-import:([0-9a-f-]{36})$/i.exec(job.idempotency_key);
  if (!match) throw new CsvImportError("Processing job does not reference a CSV source file.");
  return match[1]!;
}

export function configuredBatchSize(env: NodeJS.ProcessEnv = process.env) {
  const raw = env.CSV_IMPORT_BATCH_SIZE;
  if (!raw) return 250;
  const size = Number(raw);
  if (!Number.isInteger(size) || size < 1 || size > 3_000) throw new Error("CSV_IMPORT_BATCH_SIZE must be an integer from 1 through 3000.");
  return size;
}

export async function processCsvImportJob(job: ClaimedJob, workerId: string) {
  const sourceFileId = sourceFileIdFor(job);
  const source = await getCsvImportSource(job.campaign_id, sourceFileId);
  if (!source) throw new CsvImportError("The uploaded CSV source file is missing or unavailable.");
  await setCsvJobRunning(job.id, job.campaign_id, workerId);
  const storage = createS3Storage(getStorageConfig());
  const abortController = new AbortController();
  let leaseLost = false;
  let renewing = false;
  const renew = async () => {
    if (renewing || leaseLost) return;
    renewing = true;
    try {
      if (!await renewProcessingJobLease(job.id, workerId, CSV_IMPORT_LEASE_SECONDS)) {
        leaseLost = true;
        abortController.abort(new Error("Processing lease was lost."));
      }
    } catch {
      leaseLost = true;
      abortController.abort(new Error("Processing lease could not be renewed."));
    } finally { renewing = false; }
  };
  const timer = setInterval(() => void renew(), Math.floor(CSV_IMPORT_LEASE_SECONDS * 1000 / 3));
  try {
    const stream = await storage.getStream(source.objectKey);
    const counters = await importCsv({
      stream, campaignId: job.campaign_id, sourceFileId, jobId: job.id, workerId,
      leaseSeconds: CSV_IMPORT_LEASE_SECONDS, batchSize: configuredBatchSize(),
      repository: createCsvDatabaseRepository(), signal: abortController.signal,
    });
    if (leaseLost) return;
    await completeCsvImport(job.id, job.campaign_id, workerId, counters.totalDataRowsEncountered);
  } finally { clearInterval(timer); storage.close(); }
}

export async function recordCsvImportFailure(job: ClaimedJob, workerId: string, error: unknown) {
  const permanent = error instanceof CsvImportError || (error instanceof Error && (error.message.includes("not configured") || error.message.includes("CSV_IMPORT_BATCH_SIZE")));
  const message = permanent ? error.message : "A storage or database error interrupted CSV import; the job will resume from its last committed checkpoint.";
  return failCsvImport(job.id, job.campaign_id, workerId, message, !permanent);
}
