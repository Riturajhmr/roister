import { Parser, type CsvError, type Info } from "csv-parse";
import type { Readable } from "node:stream";
import type { CsvImportErrorWrite, CsvLeadWrite, ImportCounters } from "@roister/database";
import { normalizeAndValidateEmail } from "./email.js";

export const DEFAULT_CSV_BATCH_SIZE = 250;
const REQUIRED_HEADERS = [
  "First Name", "Last Name", "Full Name", "Title", "Organization", "Email",
  "Company Name", "Company Name for Emails", "Company Website", "Company LinkedIn",
  "Company Industry", "Company Employee Count", "Company Description",
];

export type CsvImportCheckpoint = { lastProcessedRow: number | null; lastCommittedBatch: number; checkpointData: ImportCounters };
export interface CsvImportRepository {
  loadCheckpoint(jobId: string): Promise<CsvImportCheckpoint | null>;
  loadAcceptedEmails(campaignId: string, sourceFileId: string, throughRow: number): Promise<Array<{ email: string; sourceRowNumber: number }>>;
  commitBatch(input: { jobId: string; campaignId: string; sourceFileId: string; workerId: string; leaseSeconds: number; rows: CsvLeadWrite[]; errors: CsvImportErrorWrite[]; counters: ImportCounters; lastProcessedRow: number; batchNumber: number; final?: boolean }): Promise<void>;
}

export type CsvImportInput = {
  stream: Readable;
  campaignId: string;
  sourceFileId: string;
  jobId: string;
  workerId: string;
  leaseSeconds: number;
  batchSize?: number;
  repository: CsvImportRepository;
  signal?: AbortSignal;
};

export class CsvImportError extends Error {
  constructor(message: string, readonly sourceRowNumber?: number) { super(message); this.name = "CsvImportError"; }
}

type CsvEnvelope = { record: string[]; sourceRowNumber: number; rawRecord?: string };
type SkippedRecord = { sourceRowNumber: number; raw: string; message: string };

const emptyCounters = (): ImportCounters => ({
  totalDataRowsEncountered: 0, blankEmailRows: 0, malformedEmailRows: 0, duplicateEmailRows: 0,
  malformedCsvRows: 0, validUniqueEmailRowsRetained: 0, rowsSuccessfullyPersisted: 0, rowsNeedingReview: 0,
});

function validateHeader(cells: string[]) {
  if (!cells.length || cells.every((cell) => !cell.trim())) throw new CsvImportError("CSV header row is empty.", 1);
  if (cells.some((cell) => !cell)) throw new CsvImportError("CSV header contains an empty column name.", 1);
  if (new Set(cells).size !== cells.length) throw new CsvImportError("CSV header contains duplicate column names.", 1);
  const missing = REQUIRED_HEADERS.filter((header) => !cells.includes(header));
  if (missing.length) throw new CsvImportError(`CSV header is missing required source columns: ${missing.join(", ")}.`, 1);
}

function nullable(value: string | undefined) { return value === undefined || value === "" ? null : value; }

function mapFields(headers: string[], cells: string[]) {
  const rawData: Record<string, unknown> = {};
  headers.forEach((header, index) => { if (cells[index] !== undefined) rawData[header] = cells[index]; });
  if (cells.length > headers.length) rawData.__extra_columns = cells.slice(headers.length);
  return rawData;
}

function toLead(input: { headers: string[]; cells: string[]; sourceRowNumber: number; campaignId: string; sourceFileId: string; raw?: string; malformedReason?: string; seen: Set<string>; counters: ImportCounters }): { lead: CsvLeadWrite; errors: CsvImportErrorWrite[] } {
  const { headers, cells, sourceRowNumber, campaignId, sourceFileId, raw, malformedReason, seen, counters } = input;
  counters.totalDataRowsEncountered += 1;
  const rawData = malformedReason ? { ...mapFields(headers, cells), __csv_raw_record: raw ?? cells.join(","), __csv_error: malformedReason } : mapFields(headers, cells);
  let status: CsvLeadWrite["ingestionStatus"] = "accepted";
  let reason: string | null = null;
  const errors: CsvImportErrorWrite[] = [];
  let originalEmail = cells[headers.indexOf("Email")];
  let normalizedEmail: string | null = null;
  if (malformedReason) {
    status = "error"; reason = "malformed_csv_row";
    counters.malformedCsvRows += 1; counters.rowsNeedingReview += 1;
    errors.push({ sourceRowNumber, errorType: "malformed_csv_row", errorMessage: malformedReason });
  } else {
    const trimmed = (originalEmail ?? "").trim();
    if (!trimmed) {
      status = "dropped"; reason = "blank_email"; counters.blankEmailRows += 1;
    } else {
      normalizedEmail = normalizeAndValidateEmail(trimmed);
      if (!normalizedEmail) {
        status = "dropped"; reason = "malformed_email"; counters.malformedEmailRows += 1;
      } else if (seen.has(normalizedEmail)) {
        status = "dropped"; reason = "duplicate_email"; counters.duplicateEmailRows += 1;
      } else {
        seen.add(normalizedEmail); counters.validUniqueEmailRowsRetained += 1;
      }
    }
  }
  const cell = (name: string) => cells[headers.indexOf(name)];
  const originalCompanyName = cell("Company Name") || cell("Organization") || cell("Company Name for Emails");
  return {
    lead: {
      campaignId, sourceFileId, sourceRowNumber, rawData,
      originalFirstName: nullable(cell("First Name")), originalLastName: nullable(cell("Last Name")),
      originalFullName: nullable(cell("Full Name")), originalTitle: nullable(cell("Title")),
      originalCompanyName: nullable(originalCompanyName), originalEmail: nullable(originalEmail),
      normalizedEmail, emailDomain: normalizedEmail?.split("@")[1] ?? null,
      ingestionStatus: status, dropReason: reason,
    },
    errors,
  };
}

export async function importCsv(input: CsvImportInput): Promise<ImportCounters> {
  const batchSize = input.batchSize ?? DEFAULT_CSV_BATCH_SIZE;
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 3_000) throw new Error("CSV batch size must be an integer between 1 and 3000.");
  const checkpoint = await input.repository.loadCheckpoint(input.jobId);
  const lastCommittedRow = checkpoint?.lastProcessedRow ?? 0;
  const counters = { ...emptyCounters(), ...(checkpoint?.checkpointData ?? {}) };
  const priorAccepted = await input.repository.loadAcceptedEmails(input.campaignId, input.sourceFileId, lastCommittedRow);
  const seen = new Set(priorAccepted.map((entry) => entry.email));
  let logicalRow = 0;
  let headers: string[] | undefined;
  let lastProcessedRow = Math.max(0, lastCommittedRow);
  let batchNumber = checkpoint?.lastCommittedBatch ?? 0;
  let batch: CsvLeadWrite[] = [];
  let batchErrors: CsvImportErrorWrite[] = [];
  const skipped: SkippedRecord[] = [];

  const parser = new Parser({
    bom: true, columns: false, info: true, raw: true, relax_column_count: true,
    skip_records_with_error: true, max_record_size: 2 * 1024 * 1024,
    on_record(record, context) {
      logicalRow += 1;
      const envelope = record as unknown as CsvEnvelope;
      envelope.sourceRowNumber = logicalRow;
      envelope.rawRecord = context.raw;
      return envelope as unknown as string[];
    },
    on_skip(error: CsvError | undefined, raw: string | undefined) {
      logicalRow += 1;
      skipped.push({ sourceRowNumber: logicalRow, raw: raw ?? "", message: error ? `CSV parser error (${error.code}).` : "CSV parser skipped a malformed row." });
    },
  });
  const abort = () => {
    const reason = input.signal?.reason instanceof Error ? input.signal.reason : new Error("CSV import was stopped.");
    input.stream.destroy(reason);
    parser.destroy(reason);
  };
  if (input.signal?.aborted) abort();
  else input.signal?.addEventListener("abort", abort, { once: true });
  const persistRow = async (sourceRowNumber: number, cells: string[], raw?: string, malformedReason?: string) => {
    if (!headers) {
      if (sourceRowNumber !== 1) throw new CsvImportError("CSV parser could not read a valid header row.", sourceRowNumber);
      headers = cells;
      validateHeader(headers);
      return;
    }
    if (sourceRowNumber <= lastCommittedRow) return;
    const malformed = malformedReason ?? (cells.length !== headers.length ? `CSV row has ${cells.length} columns; expected ${headers.length}.` : undefined);
    const mapped = toLead({ headers, cells, sourceRowNumber, campaignId: input.campaignId, sourceFileId: input.sourceFileId, raw, malformedReason: malformed, seen, counters });
    batch.push(mapped.lead); batchErrors.push(...mapped.errors); lastProcessedRow = sourceRowNumber;
    if (batch.length >= batchSize) await flush(false);
  };
  const flush = async (final: boolean) => {
    if (!batch.length && !final) return;
    if (batch.length) { counters.rowsSuccessfullyPersisted += batch.length; batchNumber += 1; }
    await input.repository.commitBatch({ jobId: input.jobId, campaignId: input.campaignId, sourceFileId: input.sourceFileId, workerId: input.workerId, leaseSeconds: input.leaseSeconds, rows: batch, errors: batchErrors, counters: { ...counters }, lastProcessedRow: Math.max(1, lastProcessedRow), batchNumber, final });
    batch = []; batchErrors = [];
  };
  try {
    const parsed = input.stream.pipe(parser);
    for await (const value of parsed) {
      const item = value as { record: string[]; sourceRowNumber: number; raw?: string; info: Info };
      while (skipped.length && skipped[0]!.sourceRowNumber < item.sourceRowNumber) {
        const skippedRow = skipped.shift()!;
        await persistRow(skippedRow.sourceRowNumber, [], skippedRow.raw, skippedRow.message);
      }
      await persistRow(item.sourceRowNumber, item.record, item.raw);
    }
    while (skipped.length) {
      const skippedRow = skipped.shift()!;
      await persistRow(skippedRow.sourceRowNumber, [], skippedRow.raw, skippedRow.message);
    }
    if (!headers) throw new CsvImportError("CSV file is empty; a header row is required.");
    if (lastProcessedRow === 0) lastProcessedRow = 1;
    await flush(true);
    return { ...counters };
  } catch (error) {
    input.stream.destroy();
    throw error;
  } finally {
    input.signal?.removeEventListener("abort", abort);
  }
}
