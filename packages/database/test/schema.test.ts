import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";
import { getTableName } from "drizzle-orm";
import { getTableConfig } from "drizzle-orm/pg-core";
import { campaignStatusSchema, fitEvaluationStatusSchema } from "@roister/shared";
import {
  campaigns,
  campaignFiles,
  companyFitCache,
  finalQualificationResults,
  titleFitCache,
  icpProfiles,
  leads,
  processingCheckpoints,
  processingErrors,
  processingJobs,
  promptVersions,
  qualificationResults,
} from "../src/schema/index.js";
import { checkDatabaseHealth, getDatabase, getDatabasePool } from "../src/index.js";
import { claimNextProcessingJob } from "../src/job-claims.js";
import { reconcileTitleFitCounters } from "../src/title-fit.js";
import type { NewCampaign, NewProcessingJob } from "../src/index.js";

test("exports all twelve database tables and inferred insert types", () => {
  const names = [
    campaigns, campaignFiles, icpProfiles, promptVersions, processingJobs, companyFitCache, titleFitCache,
    leads, qualificationResults, finalQualificationResults, processingErrors, processingCheckpoints,
  ].map(getTableName);
  assert.deepEqual(names, [
    "campaigns", "campaign_files", "icp_profiles", "prompt_versions", "processing_jobs",
    "company_fit_cache", "title_fit_cache", "leads", "qualification_results", "final_qualification_results", "processing_errors", "processing_checkpoints",
  ]);

  const campaign: NewCampaign = { name: "Example campaign", status: "ready" };
  const job: Pick<NewProcessingJob, "status" | "idempotencyKey"> = { status: "queued", idempotencyKey: "initial-run" };
  assert.equal(campaign.status, "ready");
  assert.equal(job.status, "queued");
});

test("shared status schemas cover database campaign and fit states", () => {
  for (const status of ["draft", "uploading", "ready", "queued", "processing", "completed", "failed", "paused"]) {
    assert.equal(campaignStatusSchema.safeParse(status).success, true);
  }
  for (const status of ["pending", "fit", "no_fit", "needs_review", "skipped", "error"]) {
    assert.equal(fitEvaluationStatusSchema.safeParse(status).success, true);
  }
  assert.equal(campaignStatusSchema.safeParse("unknown").success, false);
});

test("schema declares key uniqueness, indexes, and qualification checks", () => {
  const jobConfig = getTableConfig(processingJobs);
  assert(jobConfig.uniqueConstraints.some((constraint) => constraint.name === "processing_jobs_campaign_idempotency_unique"));
  assert(jobConfig.indexes.some((item) => item.config.name === "processing_jobs_lease_idx"));

  const leadConfig = getTableConfig(leads);
  assert(leadConfig.uniqueConstraints.some((constraint) => constraint.name === "leads_campaign_file_row_unique"));
  assert(leadConfig.indexes.some((item) => item.config.name === "leads_normalized_email_idx"));

  const errorConfig = getTableConfig(processingErrors);
  assert(errorConfig.indexes.some((item) => item.config.name === "processing_errors_job_stage_row_type_unique"));

  const promptConfig = getTableConfig(promptVersions);
  assert(promptConfig.uniqueConstraints.some((constraint) => constraint.name === "prompt_versions_campaign_stage_version_unique"));
  assert(promptConfig.indexes.some((item) => item.config.name === "prompt_versions_one_active_per_stage"));

  const resultConfig = getTableConfig(qualificationResults);
  assert(resultConfig.checks.some((constraint) => constraint.name === "qualification_company_no_fit_skips_title"));
  assert(resultConfig.checks.some((constraint) => constraint.name === "qualification_title_fit_requires_company_fit"));
  assert(resultConfig.uniqueConstraints.some((constraint) => constraint.name === "qualification_results_lead_job_unique"));
  const finalConfig = getTableConfig(finalQualificationResults);
  assert(finalConfig.uniqueConstraints.some((constraint) => constraint.name === "final_qualification_lead_job_unique"));
  assert(finalConfig.indexes.some((item) => item.config.name === "final_qualification_job_status_idx"));

  const cacheConfig = getTableConfig(companyFitCache);
  assert(cacheConfig.uniqueConstraints.some((constraint) => constraint.name === "company_fit_cache_campaign_fingerprint_unique"));
  assert(cacheConfig.checks.some((constraint) => constraint.name === "company_fit_cache_status_result_only"));
  assert.equal(cacheConfig.foreignKeys.length, 4);

  const titleCacheConfig = getTableConfig(titleFitCache);
  assert(titleCacheConfig.uniqueConstraints.some((constraint) => constraint.name === "title_fit_cache_campaign_fingerprint_unique"));
  assert(titleCacheConfig.checks.some((constraint) => constraint.name === "title_fit_cache_status_result_only"));
  assert(titleCacheConfig.columns.some((column) => column.name === "llm_call"));
  assert.equal(titleCacheConfig.foreignKeys.length, 4);

  assert.equal(getTableConfig(campaignFiles).foreignKeys.length, 1);
  assert.equal(getTableConfig(icpProfiles).foreignKeys.length, 2);
  assert.equal(getTableConfig(processingErrors).foreignKeys.length, 3);
  assert.equal(getTableConfig(processingCheckpoints).foreignKeys.length, 1);
});

test("ICP and prompt schema supports extraction review and retry-safe prompt history", async () => {
  const icpConfig = getTableConfig(icpProfiles);
  assert(icpConfig.columns.some((column) => column.name === "source_text"));
  assert(icpConfig.columns.some((column) => column.name === "extraction_metadata"));
  assert(icpConfig.indexes.some((index) => index.config.name === "icp_profiles_source_file_unique"));

  const promptConfig = getTableConfig(promptVersions);
  assert(promptConfig.uniqueConstraints.some((constraint) => constraint.name === "prompt_versions_campaign_stage_version_unique"));
  assert(promptConfig.indexes.some((index) => index.config.name === "prompt_versions_one_active_per_stage"));
  assert(promptConfig.indexes.some((index) => index.config.name === "prompt_versions_generation_key_unique"));
  assert(promptConfig.columns.some((column) => column.name === "provider_name"));
  assert(promptConfig.columns.some((column) => column.name === "model_name"));

  const migrationFiles = (await readdir(new URL("../drizzle/", import.meta.url))).filter((file) => /^\d+_.*\.sql$/.test(file)).sort();
  const migrations = await Promise.all(migrationFiles.map((file) => readFile(new URL(`../drizzle/${file}`, import.meta.url), "utf8")));
  const allMigrations = migrations.join("\n");
  assert.match(allMigrations, /source_text/);
  assert.match(allMigrations, /generation_key/);
  assert.match(allMigrations, /processing_errors_job_stage_type_without_row_unique/);
  assert.match(allMigrations, /title_fit_cache_campaign_fingerprint_unique/);
  assert.match(allMigrations, /qualification_results_title_fit_job_status_idx/);
});

test("Drizzle Kit config and database scripts are present without requiring credentials", async () => {
  const configText = await readFile(new URL("../drizzle.config.ts", import.meta.url), "utf8");
  const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as {
    scripts: Record<string, string>;
  };
  assert.match(configText, /dialect:\s*["']postgresql["']/);
  assert.match(configText, /process\.env\.DATABASE_URL/);
  assert.match(configText, /schema:\s*["']\.\/src\/schema\/index\.ts["']/);
  assert.ok(packageJson.scripts["db:generate"]);
  assert.ok(packageJson.scripts["db:migrate"]);
  assert.ok(packageJson.scripts["db:studio"]);
  const migrationFiles = await readdir(new URL("../drizzle/", import.meta.url));
  const migrationName = migrationFiles.find((file) => /^\d+_.*\.sql$/.test(file));
  assert.ok(migrationName, "expected generated SQL migration");
  const migrationSql = await readFile(new URL(`../drizzle/${migrationName}`, import.meta.url), "utf8");
  assert.match(migrationSql, /CREATE TABLE "campaigns"/);
  assert.match(migrationSql, /ON DELETE cascade/);
});

test("database package import does not require a Neon connection", () => {
  const previousUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    assert.throws(() => getDatabase(), /DATABASE_URL is not configured/);
    assert.throws(() => getDatabasePool(), /DATABASE_URL is not configured/);
  } finally {
    if (previousUrl !== undefined) process.env.DATABASE_URL = previousUrl;
  }
});

test("health check and claim validation do not connect without configuration", async () => {
  const previousUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    assert.deepEqual(await checkDatabaseHealth(), { configured: false, healthy: false });
    await assert.rejects(claimNextProcessingJob(" "), /workerId must not be blank/);
    await assert.rejects(claimNextProcessingJob("worker-1", 0), /leaseSeconds must be an integer/);
    await assert.rejects(claimNextProcessingJob("worker-1", 90, "title_fit"), /DATABASE_URL is not configured/);
  } finally {
    if (previousUrl !== undefined) process.env.DATABASE_URL = previousUrl;
  }
});

test("title-fit reporting counters reconcile statuses, pending rows, failures, calls, and reuse", () => {
  const counters = reconcileTitleFitCounters({ eligible: 12, fit: 4, noFit: 3, needsReview: 2, failed: 1, llmCalls: 8, cachedReused: 4, uniqueInputs: 9 });
  assert.deepEqual(counters, { eligibleTitleFitLeads: 12, processed: 10, titleFit: 4, titleNoFit: 3, titleNeedsReview: 2, pendingTitleFit: 2, failedTitleFit: 1, llmCalls: 8, cachedEvaluationsReused: 4, uniqueTitleInputs: 9 });
  assert.throws(() => reconcileTitleFitCounters({ eligible: 2, fit: 2, noFit: 1, needsReview: 0, failed: 0, llmCalls: 3, cachedReused: 0, uniqueInputs: 3 }), /exceed the eligible-lead count/);
});
