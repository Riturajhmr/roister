import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { test } from "node:test";
import { Readable } from "node:stream";
import type { CsvImportErrorWrite, CsvLeadWrite, ImportCounters } from "@roister/database";
import { importCsv, type CsvImportCheckpoint, type CsvImportRepository } from "../src/csv/importer.js";
import { normalizeAndValidateEmail } from "../src/csv/email.js";

const headers = ["First Name", "Last Name", "Full Name", "Title", "Organization", "Email", "Company Name", "Company Name for Emails", "Company Website", "Company LinkedIn", "Company Industry", "Company Employee Count", "Company Description"];
const csvCell = (value: string) => `"${value.replaceAll('"', '""')}"`;
const makeRow = (email: string, overrides: Record<string, string> = {}) => headers.map((header) => csvCell(overrides[header] ?? (header === "Email" ? email : header === "First Name" ? "Test" : ""))).join(",");
const csv = (...rows: string[]) => `${headers.map(csvCell).join(",")}\r\n${rows.join("\r\n")}`;

class MemoryRepository implements CsvImportRepository {
  leads = new Map<string, CsvLeadWrite>();
  errors = new Map<string, CsvImportErrorWrite>();
  checkpoints = new Map<string, CsvImportCheckpoint>();
  commits: number[] = [];
  failOnCommit?: number;
  failOnce = true;
  async loadCheckpoint(jobId: string) { return this.checkpoints.get(jobId) ?? null; }
  async loadAcceptedEmails(_campaignId: string, sourceFileId: string, throughRow: number) {
    return [...this.leads.values()].filter((lead) => lead.sourceFileId === sourceFileId && lead.ingestionStatus === "accepted" && lead.normalizedEmail && lead.sourceRowNumber <= throughRow).map((lead) => ({ email: lead.normalizedEmail!, sourceRowNumber: lead.sourceRowNumber }));
  }
  async commitBatch(input: { jobId: string; campaignId: string; sourceFileId: string; rows: CsvLeadWrite[]; errors: CsvImportErrorWrite[]; counters: ImportCounters; lastProcessedRow: number; batchNumber: number; final?: boolean }) {
    const nextAttempt = this.commits.length + 1;
    if (this.failOnCommit === nextAttempt && this.failOnce) { this.failOnce = false; this.commits.push(-1); throw new Error("mock database failure"); }
    const leads = new Map(this.leads);
    const errors = new Map(this.errors);
    for (const row of input.rows) leads.set(`${row.sourceFileId}:${row.sourceRowNumber}`, row);
    for (const error of input.errors) errors.set(`${input.jobId}:${error.sourceRowNumber}:${error.errorType}`, error);
    this.leads = leads; this.errors = errors;
    this.checkpoints.set(input.jobId, { lastProcessedRow: input.lastProcessedRow, lastCommittedBatch: input.batchNumber, checkpointData: { ...input.counters } });
    this.commits.push(input.rows.length);
  }
}

const run = (text: string, repository = new MemoryRepository(), options: { batchSize?: number; jobId?: string } = {}) => importCsv({
  stream: Readable.from([Buffer.from(text)]), campaignId: "campaign-test", sourceFileId: "file-test", jobId: options.jobId ?? "job-test",
  workerId: "worker-test", leaseSeconds: 90, batchSize: options.batchSize, repository,
});

test("trims email whitespace, validates syntax, and deduplicates case-insensitively in source order", async () => {
  const repository = new MemoryRepository();
  const counts = await run(csv(
    makeRow(" Alice@Example.com "), makeRow(""), makeRow("not-an-email"), makeRow("ALICE@example.com"), makeRow("bob+tag@Example.org"),
  ), repository);
  assert.deepEqual(counts, { totalDataRowsEncountered: 5, blankEmailRows: 1, malformedEmailRows: 1, duplicateEmailRows: 1, malformedCsvRows: 0, validUniqueEmailRowsRetained: 2, rowsSuccessfullyPersisted: 5, rowsNeedingReview: 0 });
  const rows = [...repository.leads.values()].sort((left, right) => left.sourceRowNumber - right.sourceRowNumber);
  assert.equal(rows[0]?.originalEmail, " Alice@Example.com ");
  assert.equal(rows[0]?.normalizedEmail, "alice@example.com");
  assert.equal(rows[1]?.dropReason, "blank_email");
  assert.equal(rows[2]?.dropReason, "malformed_email");
  assert.equal(rows[3]?.dropReason, "duplicate_email");
  assert.equal(rows[4]?.normalizedEmail, "bob+tag@example.org");
  assert.equal(normalizeAndValidateEmail("alice@example.com"), "alice@example.com");
  assert.equal(normalizeAndValidateEmail('"alice bob"@example.com'), '"alice bob"@example.com');
  assert.equal(normalizeAndValidateEmail("alice bob@example.com"), null);
});

test("preserves source headers, quoted commas, escaped quotes, and multiline cells", async () => {
  const repository = new MemoryRepository();
  const text = csv(makeRow("jane@example.com", {
    Organization: 'The "Quoted", Group', "Company Description": "First line\nSecond line with, comma",
  }));
  await run(text, repository);
  const lead = [...repository.leads.values()][0]!;
  assert.equal(lead.rawData.Organization, 'The "Quoted", Group');
  assert.equal(lead.rawData["Company Description"], "First line\nSecond line with, comma");
});

test("persists rows with missing and extra cells as review errors, then continues", async () => {
  const repository = new MemoryRepository();
  const missing = makeRow("missing@example.com").split(",").slice(0, -1).join(",");
  const extra = `${makeRow("extra@example.com")},"unexpected"`;
  const counts = await run(csv(missing, extra, makeRow("valid@example.com")), repository);
  assert.equal(counts.totalDataRowsEncountered, 3);
  assert.equal(counts.malformedCsvRows, 2);
  assert.equal(counts.rowsNeedingReview, 2);
  assert.equal(counts.validUniqueEmailRowsRetained, 1);
  assert.equal(repository.errors.size, 2);
  assert.deepEqual([...repository.leads.values()].map((lead) => lead.ingestionStatus), ["error", "error", "accepted"]);
});

test("recovers after a malformed quoted CSV record when the parser can resynchronize", async () => {
  const repository = new MemoryRepository();
  const malformedCells = Array(headers.length).fill("");
  malformedCells[0] = 'bad"quote';
  const malformed = malformedCells.join(",");
  const text = `${headers.map(csvCell).join(",")}\n${malformed}\n${makeRow("after-error@example.com")}`;
  const counts = await run(text, repository);
  assert.equal(counts.malformedCsvRows, 1);
  assert.equal(counts.rowsNeedingReview, counts.malformedCsvRows);
  assert.equal(counts.validUniqueEmailRowsRetained, 1);
});

test("handles empty, header-only, and invalid-header files distinctly", async () => {
  const repository = new MemoryRepository();
  await assert.rejects(() => run("", repository), /empty/);
  const headerOnly = await run(headers.map(csvCell).join(","), repository, { jobId: "header-only" });
  assert.equal(headerOnly.totalDataRowsEncountered, 0);
  assert.equal(headerOnly.rowsSuccessfullyPersisted, 0);
  await assert.rejects(() => run("First Name,Email\nA,a@example.com", repository), /missing required source columns/);
});

test("processes generated large inputs in configured bounded batches", async () => {
  const repository = new MemoryRepository();
  const rows = Array.from({ length: 107 }, (_, index) => makeRow(`user${index}@example.com`));
  const counts = await run(csv(...rows), repository, { batchSize: 13 });
  assert.equal(counts.rowsSuccessfullyPersisted, 107);
  assert.ok(repository.commits.every((size) => size <= 13));
  assert.equal(repository.commits.length, 9);
});

test("database batch failure does not advance checkpoint; retry resumes and keeps accurate counters", async () => {
  const repository = new MemoryRepository(); repository.failOnCommit = 2;
  const text = csv(...Array.from({ length: 5 }, (_, index) => makeRow(`retry${index}@example.com`)));
  await assert.rejects(() => run(text, repository, { batchSize: 2 }), /mock database failure/);
  assert.equal(repository.checkpoints.get("job-test")?.lastProcessedRow, 3);
  assert.equal(repository.leads.size, 2);
  const counts = await run(text, repository, { batchSize: 2 });
  assert.equal(counts.totalDataRowsEncountered, 5);
  assert.equal(counts.rowsSuccessfullyPersisted, 5);
  assert.equal(repository.leads.size, 5);
});

test("reprocessing the same file in a new job upserts row identity instead of duplicating leads", async () => {
  const repository = new MemoryRepository();
  const text = csv(makeRow("first@example.com"), makeRow("FIRST@example.com"));
  await run(text, repository, { jobId: "job-one" });
  const secondCounts = await run(text, repository, { jobId: "job-two" });
  assert.equal(repository.leads.size, 2);
  assert.equal([...repository.leads.values()].filter((lead) => lead.ingestionStatus === "accepted").length, 1);
  assert.equal(secondCounts.duplicateEmailRows, 1);
});

test("verifies supplied sample lead CSV using the streaming parser", async () => {
  const repository = new MemoryRepository();
  const stream = createReadStream(new URL("../../../reference/sample-leads.csv", import.meta.url));
  const counts = await importCsv({ stream, campaignId: "sample-campaign", sourceFileId: "sample-file", jobId: "sample-job", workerId: "sample-worker", leaseSeconds: 90, batchSize: 50, repository });
  assert.equal(counts.totalDataRowsEncountered, 337);
  assert.equal(counts.rowsSuccessfullyPersisted, 337);
  console.log(`SAMPLE_CSV_COUNTERS ${JSON.stringify(counts)}`);
});
