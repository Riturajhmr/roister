import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const campaignStatusEnum = pgEnum("campaign_status", [
  "draft", "uploading", "ready", "queued", "processing", "completed", "failed", "paused",
]);
export const campaignFileTypeEnum = pgEnum("campaign_file_type", ["csv", "icp_pdf"]);
export const uploadStatusEnum = pgEnum("upload_status", ["pending", "uploading", "uploaded", "failed"]);
export const icpExtractionStatusEnum = pgEnum("icp_extraction_status", ["pending", "processing", "completed", "needs_review", "failed"]);
export const fitStageEnum = pgEnum("fit_stage", ["company_fit", "title_fit"]);
export const jobStatusEnum = pgEnum("processing_job_status", ["queued", "running", "retrying", "completed", "failed", "cancelled"]);
export const processingStageEnum = pgEnum("processing_stage", [
  "icp_extraction", "prompt_generation", "import", "clean", "company_fit", "title_fit", "post_fit", "finalize",
]);
export const leadIngestionStatusEnum = pgEnum("lead_ingestion_status", ["pending", "accepted", "dropped", "error"]);
export const fitEvaluationStatusEnum = pgEnum("fit_evaluation_status", ["pending", "fit", "no_fit", "needs_review", "skipped", "error"]);
export const personalEmailCheckStatusEnum = pgEnum("personal_email_check_status", [
  "pending", "passed", "failed", "allowed_company_domain", "not_applicable", "error",
]);
export const domainMatchStatusEnum = pgEnum("domain_match_status", [
  "not_checked", "verified_match", "verified_variation", "mismatch", "unknown", "error",
]);
export const deterministicValidationStatusEnum = pgEnum("deterministic_validation_status", ["pending", "passed", "rejected", "needs_review", "error"]);
export const cleanupStatusEnum = pgEnum("cleanup_status", ["pending", "passed", "needs_review", "error"]);
export const finalQualificationStatusEnum = pgEnum("final_qualification_status", ["pending", "qualified", "rejected", "needs_review", "error"]);
export const finalQualificationDecisionEnum = pgEnum("final_qualification_decision", ["qualified", "not_qualified", "needs_review"]);

const createdAt = () => timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow();

export const campaigns = pgTable("campaigns", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  status: campaignStatusEnum("status").notNull().default("draft"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  completedAt: timestamp("completed_at", { withTimezone: true, mode: "date" }),
}, (table) => [
  check("campaigns_name_not_blank", sql`length(trim(${table.name})) > 0`),
  index("campaigns_status_created_idx").on(table.status, table.createdAt),
]);

export const campaignFiles = pgTable("campaign_files", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  fileType: campaignFileTypeEnum("file_type").notNull(),
  originalFilename: text("original_filename").notNull(),
  storageProvider: varchar("storage_provider", { length: 80 }).notNull(),
  objectKey: text("object_key").notNull(),
  contentType: varchar("content_type", { length: 255 }),
  fileSize: bigint("file_size", { mode: "number" }).notNull(),
  checksum: varchar("checksum", { length: 128 }),
  uploadStatus: uploadStatusEnum("upload_status").notNull().default("pending"),
  createdAt: createdAt(),
}, (table) => [
  check("campaign_files_size_nonnegative", sql`${table.fileSize} >= 0`),
  check("campaign_files_provider_not_blank", sql`length(trim(${table.storageProvider})) > 0`),
  check("campaign_files_object_key_not_blank", sql`length(trim(${table.objectKey})) > 0`),
  index("campaign_files_campaign_created_idx").on(table.campaignId, table.createdAt),
  uniqueIndex("campaign_files_storage_object_unique").on(table.storageProvider, table.objectKey),
  uniqueIndex("campaign_files_campaign_type_active_unique").on(table.campaignId, table.fileType).where(sql`${table.uploadStatus} <> 'failed'`),
]);

export const icpProfiles = pgTable("icp_profiles", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  sourceFileId: uuid("source_file_id").notNull().references(() => campaignFiles.id, { onDelete: "restrict" }),
  extractedCriteria: jsonb("extracted_criteria").$type<Record<string, unknown>>(),
  sourceText: text("source_text"),
  extractionMetadata: jsonb("extraction_metadata").$type<Record<string, unknown>>().notNull().default({}),
  extractionStatus: icpExtractionStatusEnum("extraction_status").notNull().default("pending"),
  extractionError: text("extraction_error"),
  modelName: varchar("model_name", { length: 160 }),
  providerName: varchar("provider_name", { length: 100 }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  index("icp_profiles_campaign_created_idx").on(table.campaignId, table.createdAt),
  index("icp_profiles_source_file_idx").on(table.sourceFileId),
  uniqueIndex("icp_profiles_source_file_unique").on(table.sourceFileId),
]);

export const promptVersions = pgTable("prompt_versions", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  fitStage: fitStageEnum("fit_stage").notNull(),
  versionNumber: integer("version_number").notNull(),
  promptText: text("prompt_text").notNull(),
  sourceIcpProfileId: uuid("source_icp_profile_id").references(() => icpProfiles.id, { onDelete: "set null" }),
  isActive: boolean("is_active").notNull().default(true),
  providerName: varchar("provider_name", { length: 100 }),
  modelName: varchar("model_name", { length: 160 }),
  generationKey: varchar("generation_key", { length: 255 }),
  createdAt: createdAt(),
}, (table) => [
  check("prompt_versions_number_positive", sql`${table.versionNumber} > 0`),
  check("prompt_versions_text_not_blank", sql`length(trim(${table.promptText})) > 0`),
  unique("prompt_versions_campaign_stage_version_unique").on(table.campaignId, table.fitStage, table.versionNumber),
  uniqueIndex("prompt_versions_one_active_per_stage").on(table.campaignId, table.fitStage).where(sql`${table.isActive} = true`),
  index("prompt_versions_source_icp_idx").on(table.sourceIcpProfileId),
  uniqueIndex("prompt_versions_generation_key_unique").on(table.generationKey).where(sql`${table.generationKey} IS NOT NULL`),
]);

export const processingJobs = pgTable("processing_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  status: jobStatusEnum("status").notNull().default("queued"),
  currentStage: processingStageEnum("current_stage"),
  totalRows: integer("total_rows"),
  processedRows: integer("processed_rows").notNull().default(0),
  currentBatch: integer("current_batch").notNull().default(0),
  retryCount: integer("retry_count").notNull().default(0),
  maxRetries: integer("max_retries").notNull().default(5),
  idempotencyKey: varchar("idempotency_key", { length: 255 }).notNull(),
  lockedBy: varchar("locked_by", { length: 255 }),
  lockedUntil: timestamp("locked_until", { withTimezone: true, mode: "date" }),
  heartbeatAt: timestamp("heartbeat_at", { withTimezone: true, mode: "date" }),
  nextRetryAt: timestamp("next_retry_at", { withTimezone: true, mode: "date" }),
  lastError: text("last_error"),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }),
  completedAt: timestamp("completed_at", { withTimezone: true, mode: "date" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  check("processing_jobs_total_rows_nonnegative", sql`${table.totalRows} IS NULL OR ${table.totalRows} >= 0`),
  check("processing_jobs_processed_rows_nonnegative", sql`${table.processedRows} >= 0`),
  check("processing_jobs_batch_nonnegative", sql`${table.currentBatch} >= 0`),
  check("processing_jobs_retry_count_valid", sql`${table.retryCount} >= 0 AND ${table.maxRetries} >= 0 AND ${table.retryCount} <= ${table.maxRetries}`),
  check("processing_jobs_processed_not_over_total", sql`${table.totalRows} IS NULL OR ${table.processedRows} <= ${table.totalRows}`),
  check("processing_jobs_idempotency_not_blank", sql`length(trim(${table.idempotencyKey})) > 0`),
  unique("processing_jobs_campaign_idempotency_unique").on(table.campaignId, table.idempotencyKey),
  index("processing_jobs_status_created_idx").on(table.status, table.createdAt),
  index("processing_jobs_campaign_created_idx").on(table.campaignId, table.createdAt),
  index("processing_jobs_lease_idx").on(table.status, table.lockedUntil),
  index("processing_jobs_next_retry_idx").on(table.status, table.nextRetryAt),
]);

export const leads = pgTable("leads", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  sourceFileId: uuid("source_file_id").notNull().references(() => campaignFiles.id, { onDelete: "restrict" }),
  sourceRowNumber: integer("source_row_number").notNull(),
  rawData: jsonb("raw_data").$type<Record<string, unknown>>().notNull(),
  originalFirstName: text("original_first_name"),
  originalLastName: text("original_last_name"),
  originalFullName: text("original_full_name"),
  originalTitle: text("original_title"),
  originalCompanyName: text("original_company_name"),
  originalEmail: text("original_email"),
  cleanedFirstName: text("cleaned_first_name"),
  cleanedLastName: text("cleaned_last_name"),
  cleanedFullName: text("cleaned_full_name"),
  cleanedCompanyName: text("cleaned_company_name"),
  normalizedEmail: text("normalized_email"),
  emailDomain: text("email_domain"),
  companyDomain: text("company_domain"),
  originalCompanyDomain: text("original_company_domain"),
  normalizedCompanyDomain: text("normalized_company_domain"),
  ingestionStatus: leadIngestionStatusEnum("ingestion_status").notNull().default("pending"),
  dropReason: text("drop_reason"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  check("leads_source_row_positive", sql`${table.sourceRowNumber} > 0`),
  unique("leads_campaign_file_row_unique").on(table.campaignId, table.sourceFileId, table.sourceRowNumber),
  index("leads_campaign_created_idx").on(table.campaignId, table.createdAt, table.id),
  index("leads_campaign_status_created_idx").on(table.campaignId, table.ingestionStatus, table.createdAt),
  index("leads_source_file_row_idx").on(table.sourceFileId, table.sourceRowNumber),
  index("leads_normalized_email_idx").on(table.campaignId, table.normalizedEmail),
  index("leads_email_domain_idx").on(table.campaignId, table.emailDomain),
  index("leads_company_domain_idx").on(table.campaignId, table.companyDomain),
  index("leads_normalized_company_domain_idx").on(table.campaignId, table.normalizedCompanyDomain),
]);

export const qualificationResults = pgTable("qualification_results", {
  id: uuid("id").defaultRandom().primaryKey(),
  leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
  processingJobId: uuid("processing_job_id").notNull().references(() => processingJobs.id, { onDelete: "cascade" }),
  companyPromptVersionId: uuid("company_prompt_version_id").notNull().references(() => promptVersions.id, { onDelete: "restrict" }),
  titlePromptVersionId: uuid("title_prompt_version_id").references(() => promptVersions.id, { onDelete: "restrict" }),
  companyFitStatus: fitEvaluationStatusEnum("company_fit_status").notNull().default("pending"),
  companyFitReason: text("company_fit_reason"),
  companyFitConfidence: integer("company_fit_confidence"),
  companyFitIcpProfileId: uuid("company_fit_icp_profile_id").references(() => icpProfiles.id, { onDelete: "restrict" }),
  companyFitIcpSnapshot: jsonb("company_fit_icp_snapshot").$type<Record<string, unknown>>(),
  companyFitEvidence: jsonb("company_fit_evidence").$type<Array<{ field: string; value: string; relevance: string }>>(),
  companyFitMissingInformation: jsonb("company_fit_missing_information").$type<string[]>(),
  companyFitInputFingerprint: varchar("company_fit_input_fingerprint", { length: 64 }),
  companyFitMetadata: jsonb("company_fit_metadata").$type<Record<string, unknown>>(),
  titleFitStatus: fitEvaluationStatusEnum("title_fit_status"),
  titleFitReason: text("title_fit_reason"),
  titleFitConfidence: integer("title_fit_confidence"),
  titleFitIcpProfileId: uuid("title_fit_icp_profile_id").references(() => icpProfiles.id, { onDelete: "restrict" }),
  titleFitIcpSnapshot: jsonb("title_fit_icp_snapshot").$type<Record<string, unknown>>(),
  titleFitEvidence: jsonb("title_fit_evidence").$type<Array<{ text: string; source: string }>>(),
  titleFitMissingInformation: jsonb("title_fit_missing_information").$type<string[]>(),
  titleFitInputFingerprint: varchar("title_fit_input_fingerprint", { length: 64 }),
  titleFitMetadata: jsonb("title_fit_metadata").$type<Record<string, unknown>>(),
  personalEmailCheckStatus: personalEmailCheckStatusEnum("personal_email_check_status").notNull().default("pending"),
  domainMatchStatus: domainMatchStatusEnum("domain_match_status").notNull().default("not_checked"),
  deterministicValidationStatus: deterministicValidationStatusEnum("deterministic_validation_status").notNull().default("pending"),
  deterministicValidationReasons: jsonb("deterministic_validation_reasons").$type<string[]>(),
  personalEmailCheckReason: text("personal_email_check_reason"),
  domainMatchReason: text("domain_match_reason"),
  personNameCleanupStatus: cleanupStatusEnum("person_name_cleanup_status").notNull().default("pending"),
  personNameCleanupReason: text("person_name_cleanup_reason"),
  companyNameCleanupStatus: cleanupStatusEnum("company_name_cleanup_status").notNull().default("pending"),
  companyNameCleanupReason: text("company_name_cleanup_reason"),
  originalCompanyDomain: text("original_company_domain"),
  normalizedCompanyDomain: text("normalized_company_domain"),
  validationVersion: varchar("validation_version", { length: 40 }),
  validatedAt: timestamp("validated_at", { withTimezone: true, mode: "date" }),
  finalStatus: finalQualificationStatusEnum("final_status").notNull().default("pending"),
  finalReason: text("final_reason"),
  modelName: varchar("model_name", { length: 160 }),
  providerName: varchar("provider_name", { length: 100 }),
  evaluatedAt: timestamp("evaluated_at", { withTimezone: true, mode: "date" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  check("qualification_company_confidence_range", sql`${table.companyFitConfidence} IS NULL OR ${table.companyFitConfidence} BETWEEN 0 AND 100`),
  check("qualification_title_confidence_range", sql`${table.titleFitConfidence} IS NULL OR ${table.titleFitConfidence} BETWEEN 0 AND 100`),
  check("qualification_company_no_fit_skips_title", sql`${table.companyFitStatus} <> 'no_fit' OR (${table.titleFitStatus} IS NULL AND ${table.titleFitReason} IS NULL AND ${table.titleFitConfidence} IS NULL AND ${table.titlePromptVersionId} IS NULL)`),
  check("qualification_title_eval_has_prompt", sql`${table.titleFitStatus} IS NULL OR ${table.titleFitStatus} = 'skipped' OR ${table.titlePromptVersionId} IS NOT NULL`),
  check("qualification_title_fit_requires_company_fit", sql`${table.titleFitStatus} IS NULL OR ${table.companyFitStatus} = 'fit'`),
  check("qualification_title_icp_snapshot_required", sql`${table.titleFitStatus} IS NULL OR ${table.titleFitIcpProfileId} IS NOT NULL`),
  check("qualification_title_fingerprint_valid", sql`${table.titleFitInputFingerprint} IS NULL OR length(${table.titleFitInputFingerprint}) = 64`),
  unique("qualification_results_lead_job_unique").on(table.leadId, table.processingJobId),
  check("qualification_company_icp_snapshot_required", sql`${table.companyFitStatus} = 'pending' OR ${table.companyFitIcpProfileId} IS NOT NULL`),
  check("qualification_company_fingerprint_valid", sql`${table.companyFitInputFingerprint} IS NULL OR length(${table.companyFitInputFingerprint}) = 64`),
  index("qualification_results_job_status_idx").on(table.processingJobId, table.finalStatus),
  index("qualification_results_final_status_created_idx").on(table.finalStatus, table.createdAt, table.id),
  index("qualification_results_company_fit_idx").on(table.companyFitStatus),
  index("qualification_results_title_fit_idx").on(table.titleFitStatus),
  index("qualification_results_title_fit_job_status_idx").on(table.processingJobId, table.titleFitStatus),
  index("qualification_validation_job_status_idx").on(table.processingJobId, table.deterministicValidationStatus),
  index("qualification_results_company_prompt_idx").on(table.companyPromptVersionId),
  index("qualification_results_title_prompt_idx").on(table.titlePromptVersionId),
]);

export const finalQualificationResults = pgTable("final_qualification_results", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  leadId: uuid("lead_id").notNull().references(() => leads.id, { onDelete: "cascade" }),
  processingJobId: uuid("processing_job_id").notNull().references(() => processingJobs.id, { onDelete: "cascade" }),
  companyResultId: uuid("company_result_id").references(() => qualificationResults.id, { onDelete: "set null" }),
  titleResultId: uuid("title_result_id").references(() => qualificationResults.id, { onDelete: "set null" }),
  validationResultId: uuid("validation_result_id").references(() => qualificationResults.id, { onDelete: "set null" }),
  companyPromptVersionId: uuid("company_prompt_version_id").notNull().references(() => promptVersions.id, { onDelete: "restrict" }),
  titlePromptVersionId: uuid("title_prompt_version_id").notNull().references(() => promptVersions.id, { onDelete: "restrict" }),
  icpProfileId: uuid("icp_profile_id").notNull().references(() => icpProfiles.id, { onDelete: "restrict" }),
  finalStatus: finalQualificationDecisionEnum("final_status").notNull(),
  reason: text("reason").notNull(),
  failedStages: jsonb("failed_stages").$type<string[]>().notNull().default([]),
  ruleVersion: varchar("rule_version", { length: 40 }).notNull(),
  qualificationFingerprint: varchar("qualification_fingerprint", { length: 64 }).notNull(),
  qualifiedAt: timestamp("qualified_at", { withTimezone: true, mode: "date" }),
  evaluatedAt: timestamp("evaluated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  unique("final_qualification_lead_job_unique").on(table.leadId, table.processingJobId),
  check("final_qualification_fingerprint_length", sql`length(${table.qualificationFingerprint}) = 64`),
  index("final_qualification_job_status_idx").on(table.processingJobId, table.finalStatus),
  index("final_qualification_campaign_status_idx").on(table.campaignId, table.finalStatus, table.leadId),
  index("final_qualification_fingerprint_idx").on(table.campaignId, table.qualificationFingerprint),
]);

export const companyFitCache = pgTable("company_fit_cache", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  processingJobId: uuid("processing_job_id").notNull().references(() => processingJobs.id, { onDelete: "cascade" }),
  inputFingerprint: varchar("input_fingerprint", { length: 64 }).notNull(),
  promptVersionId: uuid("prompt_version_id").notNull().references(() => promptVersions.id, { onDelete: "restrict" }),
  icpProfileId: uuid("icp_profile_id").notNull().references(() => icpProfiles.id, { onDelete: "restrict" }),
  icpSnapshot: jsonb("icp_snapshot").$type<Record<string, unknown>>().notNull().default({}),
  companyInput: jsonb("company_input").$type<Record<string, string>>().notNull(),
  status: fitEvaluationStatusEnum("status").notNull(),
  explanation: text("explanation").notNull(),
  evidence: jsonb("evidence").$type<Array<{ field: string; value: string; relevance: string }>>().notNull().default([]),
  missingInformation: jsonb("missing_information").$type<string[]>().notNull().default([]),
  confidence: integer("confidence").notNull(),
  providerName: varchar("provider_name", { length: 100 }).notNull(),
  modelName: varchar("model_name", { length: 160 }).notNull(),
  createdAt: createdAt(),
}, (table) => [
  check("company_fit_cache_status_result_only", sql`${table.status} IN ('fit', 'no_fit', 'needs_review', 'error')`),
  check("company_fit_cache_confidence_range", sql`${table.confidence} BETWEEN 0 AND 100`),
  check("company_fit_cache_fingerprint_length", sql`length(${table.inputFingerprint}) = 64`),
  unique("company_fit_cache_campaign_fingerprint_unique").on(table.campaignId, table.inputFingerprint),
  index("company_fit_cache_versions_idx").on(table.promptVersionId, table.icpProfileId),
]);

export const titleFitCache = pgTable("title_fit_cache", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  processingJobId: uuid("processing_job_id").notNull().references(() => processingJobs.id, { onDelete: "cascade" }),
  inputFingerprint: varchar("input_fingerprint", { length: 64 }).notNull(),
  promptVersionId: uuid("prompt_version_id").notNull().references(() => promptVersions.id, { onDelete: "restrict" }),
  icpProfileId: uuid("icp_profile_id").notNull().references(() => icpProfiles.id, { onDelete: "restrict" }),
  icpSnapshot: jsonb("icp_snapshot").$type<Record<string, unknown>>().notNull(),
  personInput: jsonb("person_input").$type<Record<string, string>>().notNull(),
  status: fitEvaluationStatusEnum("status").notNull(),
  explanation: text("explanation").notNull(),
  evidence: jsonb("evidence").$type<Array<{ text: string; source: string }>>().notNull().default([]),
  missingInformation: jsonb("missing_information").$type<string[]>().notNull().default([]),
  confidence: integer("confidence").notNull(),
  providerName: varchar("provider_name", { length: 100 }).notNull(),
  modelName: varchar("model_name", { length: 160 }).notNull(),
  llmCall: boolean("llm_call").notNull().default(false),
  createdAt: createdAt(),
}, (table) => [
  check("title_fit_cache_status_result_only", sql`${table.status} IN ('fit', 'no_fit', 'needs_review', 'error')`),
  check("title_fit_cache_confidence_range", sql`${table.confidence} BETWEEN 0 AND 100`),
  check("title_fit_cache_fingerprint_length", sql`length(${table.inputFingerprint}) = 64`),
  unique("title_fit_cache_campaign_fingerprint_unique").on(table.campaignId, table.inputFingerprint),
  index("title_fit_cache_versions_idx").on(table.promptVersionId, table.icpProfileId),
]);

export const processingErrors = pgTable("processing_errors", {
  id: uuid("id").defaultRandom().primaryKey(),
  campaignId: uuid("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  processingJobId: uuid("processing_job_id").notNull().references(() => processingJobs.id, { onDelete: "cascade" }),
  leadId: uuid("lead_id").references(() => leads.id, { onDelete: "set null" }),
  sourceRowNumber: integer("source_row_number"),
  stage: processingStageEnum("stage").notNull(),
  errorType: varchar("error_type", { length: 160 }).notNull(),
  errorMessage: text("error_message").notNull(),
  isRetryable: boolean("is_retryable").notNull().default(false),
  createdAt: createdAt(),
}, (table) => [
  check("processing_errors_source_row_positive", sql`${table.sourceRowNumber} IS NULL OR ${table.sourceRowNumber} > 0`),
  index("processing_errors_campaign_created_idx").on(table.campaignId, table.createdAt, table.id),
  index("processing_errors_job_created_idx").on(table.processingJobId, table.createdAt),
  index("processing_errors_lead_idx").on(table.leadId),
  index("processing_errors_campaign_stage_idx").on(table.campaignId, table.stage),
  uniqueIndex("processing_errors_job_stage_row_type_unique").on(table.processingJobId, table.stage, table.sourceRowNumber, table.errorType).where(sql`${table.sourceRowNumber} IS NOT NULL`),
  uniqueIndex("processing_errors_job_stage_type_without_row_unique").on(table.processingJobId, table.stage, table.errorType).where(sql`${table.sourceRowNumber} IS NULL`),
]);

export const processingCheckpoints = pgTable("processing_checkpoints", {
  id: uuid("id").defaultRandom().primaryKey(),
  processingJobId: uuid("processing_job_id").notNull().references(() => processingJobs.id, { onDelete: "cascade" }),
  stage: processingStageEnum("stage").notNull(),
  lastProcessedRow: integer("last_processed_row"),
  lastCommittedBatch: integer("last_committed_batch").notNull().default(0),
  checkpointData: jsonb("checkpoint_data").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  check("processing_checkpoints_last_row_positive", sql`${table.lastProcessedRow} IS NULL OR ${table.lastProcessedRow} > 0`),
  check("processing_checkpoints_batch_nonnegative", sql`${table.lastCommittedBatch} >= 0`),
  unique("processing_checkpoints_job_stage_unique").on(table.processingJobId, table.stage),
  index("processing_checkpoints_stage_idx").on(table.stage, table.updatedAt),
]);

export type Campaign = typeof campaigns.$inferSelect;
export type NewCampaign = typeof campaigns.$inferInsert;
export type CampaignFile = typeof campaignFiles.$inferSelect;
export type NewCampaignFile = typeof campaignFiles.$inferInsert;
export type IcpProfile = typeof icpProfiles.$inferSelect;
export type NewIcpProfile = typeof icpProfiles.$inferInsert;
export type PromptVersion = typeof promptVersions.$inferSelect;
export type NewPromptVersion = typeof promptVersions.$inferInsert;
export type ProcessingJob = typeof processingJobs.$inferSelect;
export type NewProcessingJob = typeof processingJobs.$inferInsert;
export type Lead = typeof leads.$inferSelect;
export type NewLead = typeof leads.$inferInsert;
export type QualificationResult = typeof qualificationResults.$inferSelect;
export type NewQualificationResult = typeof qualificationResults.$inferInsert;
export type CompanyFitCacheRecord = typeof companyFitCache.$inferSelect;
export type NewCompanyFitCacheRecord = typeof companyFitCache.$inferInsert;
export type TitleFitCacheRecord = typeof titleFitCache.$inferSelect;
export type NewTitleFitCacheRecord = typeof titleFitCache.$inferInsert;
export type ProcessingError = typeof processingErrors.$inferSelect;
export type NewProcessingError = typeof processingErrors.$inferInsert;
export type ProcessingCheckpoint = typeof processingCheckpoints.$inferSelect;
export type NewProcessingCheckpoint = typeof processingCheckpoints.$inferInsert;
