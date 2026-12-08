import assert from "node:assert/strict";
import test from "node:test";
import { cleanCompanyName, cleanPersonName, isEligibleValidationCandidate, matchCompanyDomain, normalizeDomain, parsePersonalEmailDomains, parseVerifiedAliases, validateLead } from "../src/clean/engine.js";
import { processDeterministicValidationJob } from "../src/clean/process-job.js";

test("only accepted leads with current company and title fit results are eligible", () => {
  const current = { ingestionStatus: "accepted", companyFitStatus: "fit", titleFitStatus: "fit", companyPromptId: "c", activeCompanyPromptId: "c", titlePromptId: "t", activeTitlePromptId: "t", companyIcpId: "i", titleIcpId: "i", activeIcpId: "i", companySnapshot: { sectors: ["saas"] }, titleSnapshot: { sectors: ["saas"] }, activeSnapshot: { sectors: ["saas"] }, companyFingerprint: "x", titleFingerprint: "y" };
  assert.equal(isEligibleValidationCandidate(current), true);
  assert.equal(isEligibleValidationCandidate({ ...current, companyFitStatus: "no_fit" }), false);
  assert.equal(isEligibleValidationCandidate({ ...current, titleFitStatus: "needs_review" }), false);
  assert.equal(isEligibleValidationCandidate({ ...current, activeTitlePromptId: "old" }), false);
  assert.equal(isEligibleValidationCandidate({ ...current, ingestionStatus: "dropped" }), false);
});

test("personal email providers reject; explicit company evidence can allow a verified alias", () => {
  assert.equal(validateLead({ email: "person@gmail.com", personName: "Jane Smith", companyName: "Acme", companyDomain: "acme.com" }).status, "rejected");
  const aliases = parseVerifiedAliases("google.com=gmail.com");
  assert.equal(validateLead({ email: "person@gmail.com", personName: "Jane Smith", companyName: "Google", companyDomain: "google.com" }, aliases).personalEmailStatus, "allowed_company_domain");
  assert.equal(parsePersonalEmailDomains("examplemail.test").has("examplemail.test"), true);
});

test("domain normalization and matching are exact, subdomain-safe, and alias-aware", () => {
  assert.equal(normalizeDomain("  WWW.Acme.COM.."), null);
  assert.equal(normalizeDomain(" HTTPS://WWW.Acme.COM./path "), "acme.com");
  assert.deepEqual(matchCompanyDomain("acme.com", "acme.com").status, "verified_match");
  assert.equal(matchCompanyDomain("mail.acme.com", "acme.com").status, "verified_variation");
  assert.equal(matchCompanyDomain("notacme.com", "acme.com").status, "mismatch");
  assert.equal(matchCompanyDomain("acme-example.com", "acme.com").status, "mismatch");
  assert.equal(matchCompanyDomain("acme.io", "acme.com", parseVerifiedAliases("acme.com=acme.io")).status, "verified_variation");
  assert.equal(matchCompanyDomain("acme.com", null).status, "unknown");
});

test("person cleanup follows titles and symbol rules while preserving international letters", () => {
  for (const [input, expected] of [["Dr. Mary Ann", "Mary"], ["Prof John Smith", "John"], ["Mr. Rahul Kumar", "Rahul"], ["Jane Smith", "Jane Smith"], ["Mary Ann", "Mary Ann"], ["Dr. John", "John"], ["👩🏽‍💻 Zoë Nguyễn", "Zoë"], ["李 小龍", "李 小龍"]]) assert.equal(cleanPersonName(input).value, expected, input);
  assert.equal(cleanPersonName("💫 123").status, "needs_review");
});

test("company cleanup trims legal suffixes and clear marketing/acronym decorations", () => {
  for (const [input, expected] of [["Acme Inc", "Acme"], ["Northwind LLC", "Northwind"], ["Example Ltd.", "Example"], ["Coastal Systems Pte Ltd", "Coastal Systems"], ["Forceget Supply Chain Logistics - Powered by AI", "Forceget Supply Chain Logistics"], ["TFWW, Inc (TForce Worldwide)", "TForce Worldwide"]]) assert.equal(cleanCompanyName(input).value, expected, input);
  assert.equal(cleanCompanyName("Acme (Northwind)").value, "Acme Northwind");
  assert.equal(cleanCompanyName("IBM (Acme Solutions)").value, "IBM Acme Solutions");
});

test("validation preserves input values and is deterministic across retries", () => {
  const input = { email: " User@ACME.COM ", personName: "Dr. Jane Smith", companyName: "Acme Inc", companyDomain: " ACME.COM. " };
  const first = validateLead(input);
  const second = validateLead(input);
  assert.deepEqual(first, second);
  assert.equal(input.email, " User@ACME.COM ");
  assert.equal(input.personName, "Dr. Jane Smith");
  assert.equal(input.companyName, "Acme Inc");
  assert.equal(first.status, "passed");
  assert.equal(first.cleanedFullName, "Jane");
  assert.equal(first.cleanedCompanyName, "Acme");
});

test("worker resumes after a failed batch and persists each lead once", async () => {
  const titleJobId = "55555555-5555-4555-8555-555555555555";
  const job = { id: "clean-job", campaign_id: "campaign", idempotency_key: `clean:1.0.0:${titleJobId}` };
  const rows = [1, 2, 3].map((row) => ({ id: `lead-${row}`, source_row_number: row, raw_data: { Email: `person${row}@acme.com`, "Company Website": "https://acme.com", "Company Name": "Acme Inc" }, original_full_name: `Jane ${row}`, original_first_name: null, original_last_name: null, original_company_name: "Acme Inc", original_email: `person${row}@acme.com` }));
  let checkpoint: { last_processed_row: number; last_committed_batch: number; checkpoint_data: { lastProcessedLeadId: string } } | null = null;
  const persisted = new Map<string, unknown>();
  let failed = false;
  let completed = 0;
  const dependencies = {
    getContext: async () => ({ titleJobId }) as never,
    countEligible: async () => 3,
    getCheckpoint: async () => checkpoint,
    getBatch: async ({ afterRow, afterLeadId, limit }: { afterRow: number; afterLeadId: string; limit: number }) => rows.filter((row) => row.source_row_number > afterRow || (row.source_row_number === afterRow && row.id > afterLeadId)).slice(0, limit) as never,
    persistBatch: async (input: { rows: Array<{ leadId: string }>; lastProcessedRow: number; lastProcessedLeadId: string; batchNumber: number }) => {
      if (!failed && input.rows[0]?.leadId === "lead-2") { failed = true; throw new Error("simulated persistence interruption"); }
      for (const row of input.rows) persisted.set(row.leadId, row);
      checkpoint = { last_processed_row: input.lastProcessedRow, last_committed_batch: input.batchNumber, checkpoint_data: { lastProcessedLeadId: input.lastProcessedLeadId } };
    },
    complete: async () => { completed++; },
    renew: async () => true,
  };
  await assert.rejects(processDeterministicValidationJob(job, "worker", dependencies, { CLEAN_BATCH_SIZE: "1" }));
  assert.equal(checkpoint?.last_processed_row, 1);
  await processDeterministicValidationJob(job, "worker", dependencies, { CLEAN_BATCH_SIZE: "1" });
  assert.equal(persisted.size, 3);
  assert.equal(completed, 1);
});
