import assert from "node:assert/strict";
import test from "node:test";
import { evaluateFinalQualification } from "../src/finalize/engine.js";
import { processFinalQualificationJob } from "../src/finalize/process-job.js";

function input(overrides: Partial<Parameters<typeof evaluateFinalQualification>[0]> = {}) {
  return { leadId: "lead", campaignId: "campaign", companyFitStatus: "fit", companyFitReason: "Company fits", companyFitCurrent: true, titleFitStatus: "fit", titleFitReason: "Title fits", titleFitCurrent: true, validationStatus: "passed", validationReasons: [], validationCurrent: true, companyResultId: "c-result", titleResultId: "t-result", validationResultId: "v-result", companyPromptVersionId: "c-prompt", titlePromptVersionId: "t-prompt", icpProfileId: "icp", ...overrides };
}

test("final qualification admits only the four current passing conditions", () => {
  assert.equal(evaluateFinalQualification(input()).status, "qualified");
  for (const patch of [
    { companyFitStatus: "no_fit" }, { companyFitStatus: "needs_review" }, { titleFitStatus: "no_fit" }, { titleFitStatus: "needs_review" },
    { validationStatus: "rejected" }, { validationStatus: "needs_review" }, { companyFitStatus: null }, { titleFitStatus: null }, { validationStatus: null },
    { companyFitCurrent: false }, { titleFitCurrent: false }, { validationCurrent: false },
  ]) assert.notEqual(evaluateFinalQualification(input(patch)).status, "qualified", JSON.stringify(patch));
});

test("no-fit and rejected leads are not qualified; missing or stale evidence needs review", () => {
  assert.equal(evaluateFinalQualification(input({ companyFitStatus: "no_fit" })).status, "not_qualified");
  assert.equal(evaluateFinalQualification(input({ titleFitStatus: "no_fit" })).status, "not_qualified");
  assert.equal(evaluateFinalQualification(input({ validationStatus: "rejected" })).status, "not_qualified");
  assert.equal(evaluateFinalQualification(input({ titleFitCurrent: false })).status, "needs_review");
  assert.equal(evaluateFinalQualification(input({ validationCurrent: false })).status, "needs_review");
  assert.equal(evaluateFinalQualification(input({ companyFitCurrent: false, validationStatus: "rejected" })).status, "needs_review");
});

test("qualification fingerprints are stable for a stage tuple and change when a version changes", () => {
  const first = evaluateFinalQualification(input());
  assert.equal(first.fingerprint, evaluateFinalQualification(input()).fingerprint);
  assert.notEqual(first.fingerprint, evaluateFinalQualification(input({ titlePromptVersionId: "new-prompt" })).fingerprint);
  assert.equal(first.qualifiedAt instanceof Date, true);
  assert.equal(evaluateFinalQualification(input({ validationStatus: "rejected" })).qualifiedAt, null);
});

test("final worker resumes from the last committed checkpoint without duplicate results", async () => {
  const validationJobId = "55555555-5555-4555-8555-555555555555";
  const job = { id: "final-job", campaign_id: "campaign", idempotency_key: `finalize:1.0.0:44444444-4444-4444-8444-444444444444:${validationJobId}` };
  const pipeline = { companyPromptId: "company-prompt", titlePromptId: "title-prompt", icpProfileId: "icp", icpSnapshot: {}, companyJobId: "company-job", titleJobId: "title-job", validationJobId, titleKey: "title-key", validationKey: "clean-key" };
  const rows = [1, 2, 3].map((number) => ({ id: `lead-${number}`, source_row_number: number, company_result_id: `c-${number}`, company_fit_status: number === 1 ? "fit" : "no_fit", company_fit_reason: "company decision", company_fit_current: true, title_result_id: number === 1 ? `t-${number}` : null, title_fit_status: number === 1 ? "fit" : null, title_fit_reason: "title decision", title_fit_current: number === 1, validation_result_id: number === 1 ? `v-${number}` : null, validation_status: number === 1 ? "passed" : null, validation_reasons: null, validation_current: number === 1 }));
  let checkpoint: { last_processed_row: number; last_committed_batch: number; checkpoint_data: { lastProcessedLeadId: string } } | null = null;
  const persisted = new Map<string, unknown>();
  let crashed = false;
  let completed = 0;
  const dependencies = {
    getContext: async () => pipeline as never,
    getCheckpoint: async () => checkpoint,
    countEligible: async () => 3,
    getBatch: async ({ afterRow, afterLeadId, limit }: { afterRow: number; afterLeadId: string; limit: number }) => rows.filter((row) => row.source_row_number > afterRow || (row.source_row_number === afterRow && row.id > afterLeadId)).slice(0, limit) as never,
    persistBatch: async (batch: { rows: Array<{ leadId: string; finalStatus: string }>; lastProcessedRow: number; lastProcessedLeadId: string; batchNumber: number }) => {
      if (!crashed && batch.rows[0]?.leadId === "lead-2") { crashed = true; throw new Error("simulated persistence interruption"); }
      for (const result of batch.rows) persisted.set(result.leadId, result);
      checkpoint = { last_processed_row: batch.lastProcessedRow, last_committed_batch: batch.batchNumber, checkpoint_data: { lastProcessedLeadId: batch.lastProcessedLeadId } };
    },
    complete: async () => { completed++; },
    renew: async () => true,
  };
  await assert.rejects(processFinalQualificationJob(job, "worker", dependencies, { FINAL_QUALIFICATION_BATCH_SIZE: "1" }));
  assert.equal(checkpoint?.last_processed_row, 1);
  await processFinalQualificationJob(job, "worker", dependencies, { FINAL_QUALIFICATION_BATCH_SIZE: "1" });
  assert.equal(persisted.size, 3);
  assert.equal((persisted.get("lead-1") as { finalStatus: string }).finalStatus, "qualified");
  assert.equal((persisted.get("lead-2") as { finalStatus: string }).finalStatus, "not_qualified");
  const outcomes = [...persisted.values()].map((row) => (row as { finalStatus: string }).finalStatus);
  assert.deepEqual({ qualified: outcomes.filter((value) => value === "qualified").length, notQualified: outcomes.filter((value) => value === "not_qualified").length, needsReview: outcomes.filter((value) => value === "needs_review").length }, { qualified: 1, notQualified: 2, needsReview: 0 });
  assert.equal(outcomes.length, 1 + 2 + 0);
  assert.equal(completed, 1);
});
