CREATE TYPE "public"."campaign_file_type" AS ENUM('csv', 'icp_pdf');--> statement-breakpoint
CREATE TYPE "public"."campaign_status" AS ENUM('draft', 'uploading', 'ready', 'queued', 'processing', 'completed', 'failed', 'paused');--> statement-breakpoint
CREATE TYPE "public"."domain_match_status" AS ENUM('not_checked', 'verified_match', 'verified_variation', 'mismatch', 'unknown', 'error');--> statement-breakpoint
CREATE TYPE "public"."final_qualification_status" AS ENUM('pending', 'qualified', 'rejected', 'needs_review', 'error');--> statement-breakpoint
CREATE TYPE "public"."fit_evaluation_status" AS ENUM('pending', 'fit', 'no_fit', 'needs_review', 'skipped', 'error');--> statement-breakpoint
CREATE TYPE "public"."fit_stage" AS ENUM('company_fit', 'title_fit');--> statement-breakpoint
CREATE TYPE "public"."icp_extraction_status" AS ENUM('pending', 'processing', 'completed', 'failed');--> statement-breakpoint
CREATE TYPE "public"."processing_job_status" AS ENUM('queued', 'running', 'retrying', 'completed', 'failed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."lead_ingestion_status" AS ENUM('pending', 'accepted', 'dropped', 'error');--> statement-breakpoint
CREATE TYPE "public"."personal_email_check_status" AS ENUM('pending', 'passed', 'failed', 'allowed_company_domain', 'not_applicable', 'error');--> statement-breakpoint
CREATE TYPE "public"."processing_stage" AS ENUM('icp_extraction', 'prompt_generation', 'import', 'clean', 'company_fit', 'title_fit', 'post_fit', 'finalize');--> statement-breakpoint
CREATE TYPE "public"."upload_status" AS ENUM('pending', 'uploading', 'uploaded', 'failed');--> statement-breakpoint
CREATE TABLE "campaign_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"file_type" "campaign_file_type" NOT NULL,
	"original_filename" text NOT NULL,
	"storage_provider" varchar(80) NOT NULL,
	"object_key" text NOT NULL,
	"content_type" varchar(255),
	"file_size" bigint NOT NULL,
	"checksum" varchar(128),
	"upload_status" "upload_status" DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_files_size_nonnegative" CHECK ("campaign_files"."file_size" >= 0),
	CONSTRAINT "campaign_files_provider_not_blank" CHECK (length(trim("campaign_files"."storage_provider")) > 0),
	CONSTRAINT "campaign_files_object_key_not_blank" CHECK (length(trim("campaign_files"."object_key")) > 0)
);
--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(120) NOT NULL,
	"status" "campaign_status" DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "campaigns_name_not_blank" CHECK (length(trim("campaigns"."name")) > 0)
);
--> statement-breakpoint
CREATE TABLE "icp_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"source_file_id" uuid NOT NULL,
	"extracted_criteria" jsonb,
	"extraction_status" "icp_extraction_status" DEFAULT 'pending' NOT NULL,
	"extraction_error" text,
	"model_name" varchar(160),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "leads" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"source_file_id" uuid NOT NULL,
	"source_row_number" integer NOT NULL,
	"raw_data" jsonb NOT NULL,
	"original_first_name" text,
	"original_last_name" text,
	"original_full_name" text,
	"original_title" text,
	"original_company_name" text,
	"original_email" text,
	"cleaned_first_name" text,
	"cleaned_last_name" text,
	"cleaned_full_name" text,
	"cleaned_company_name" text,
	"normalized_email" text,
	"email_domain" text,
	"company_domain" text,
	"ingestion_status" "lead_ingestion_status" DEFAULT 'pending' NOT NULL,
	"drop_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "leads_campaign_file_row_unique" UNIQUE("campaign_id","source_file_id","source_row_number"),
	CONSTRAINT "leads_source_row_positive" CHECK ("leads"."source_row_number" > 0)
);
--> statement-breakpoint
CREATE TABLE "processing_checkpoints" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"processing_job_id" uuid NOT NULL,
	"stage" "processing_stage" NOT NULL,
	"last_processed_row" integer,
	"last_committed_batch" integer DEFAULT 0 NOT NULL,
	"checkpoint_data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "processing_checkpoints_job_stage_unique" UNIQUE("processing_job_id","stage"),
	CONSTRAINT "processing_checkpoints_last_row_positive" CHECK ("processing_checkpoints"."last_processed_row" IS NULL OR "processing_checkpoints"."last_processed_row" > 0),
	CONSTRAINT "processing_checkpoints_batch_nonnegative" CHECK ("processing_checkpoints"."last_committed_batch" >= 0)
);
--> statement-breakpoint
CREATE TABLE "processing_errors" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"processing_job_id" uuid,
	"lead_id" uuid,
	"source_row_number" integer,
	"stage" "processing_stage" NOT NULL,
	"error_type" varchar(160) NOT NULL,
	"error_message" text NOT NULL,
	"is_retryable" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "processing_errors_source_row_positive" CHECK ("processing_errors"."source_row_number" IS NULL OR "processing_errors"."source_row_number" > 0)
);
--> statement-breakpoint
CREATE TABLE "processing_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"status" "processing_job_status" DEFAULT 'queued' NOT NULL,
	"current_stage" "processing_stage",
	"total_rows" integer,
	"processed_rows" integer DEFAULT 0 NOT NULL,
	"current_batch" integer DEFAULT 0 NOT NULL,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"max_retries" integer DEFAULT 5 NOT NULL,
	"idempotency_key" varchar(255) NOT NULL,
	"locked_by" varchar(255),
	"locked_until" timestamp with time zone,
	"heartbeat_at" timestamp with time zone,
	"next_retry_at" timestamp with time zone,
	"last_error" text,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "processing_jobs_campaign_idempotency_unique" UNIQUE("campaign_id","idempotency_key"),
	CONSTRAINT "processing_jobs_total_rows_nonnegative" CHECK ("processing_jobs"."total_rows" IS NULL OR "processing_jobs"."total_rows" >= 0),
	CONSTRAINT "processing_jobs_processed_rows_nonnegative" CHECK ("processing_jobs"."processed_rows" >= 0),
	CONSTRAINT "processing_jobs_batch_nonnegative" CHECK ("processing_jobs"."current_batch" >= 0),
	CONSTRAINT "processing_jobs_retry_count_valid" CHECK ("processing_jobs"."retry_count" >= 0 AND "processing_jobs"."max_retries" >= 0 AND "processing_jobs"."retry_count" <= "processing_jobs"."max_retries"),
	CONSTRAINT "processing_jobs_processed_not_over_total" CHECK ("processing_jobs"."total_rows" IS NULL OR "processing_jobs"."processed_rows" <= "processing_jobs"."total_rows"),
	CONSTRAINT "processing_jobs_idempotency_not_blank" CHECK (length(trim("processing_jobs"."idempotency_key")) > 0)
);
--> statement-breakpoint
CREATE TABLE "prompt_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"fit_stage" "fit_stage" NOT NULL,
	"version_number" integer NOT NULL,
	"prompt_text" text NOT NULL,
	"source_icp_profile_id" uuid,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "prompt_versions_campaign_stage_version_unique" UNIQUE("campaign_id","fit_stage","version_number"),
	CONSTRAINT "prompt_versions_number_positive" CHECK ("prompt_versions"."version_number" > 0),
	CONSTRAINT "prompt_versions_text_not_blank" CHECK (length(trim("prompt_versions"."prompt_text")) > 0)
);
--> statement-breakpoint
CREATE TABLE "qualification_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lead_id" uuid NOT NULL,
	"processing_job_id" uuid NOT NULL,
	"company_prompt_version_id" uuid NOT NULL,
	"title_prompt_version_id" uuid,
	"company_fit_status" "fit_evaluation_status" DEFAULT 'pending' NOT NULL,
	"company_fit_reason" text,
	"company_fit_confidence" integer,
	"title_fit_status" "fit_evaluation_status",
	"title_fit_reason" text,
	"title_fit_confidence" integer,
	"personal_email_check_status" "personal_email_check_status" DEFAULT 'pending' NOT NULL,
	"domain_match_status" "domain_match_status" DEFAULT 'not_checked' NOT NULL,
	"final_status" "final_qualification_status" DEFAULT 'pending' NOT NULL,
	"final_reason" text,
	"model_name" varchar(160),
	"evaluated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "qualification_results_lead_job_unique" UNIQUE("lead_id","processing_job_id"),
	CONSTRAINT "qualification_company_confidence_range" CHECK ("qualification_results"."company_fit_confidence" IS NULL OR "qualification_results"."company_fit_confidence" BETWEEN 0 AND 100),
	CONSTRAINT "qualification_title_confidence_range" CHECK ("qualification_results"."title_fit_confidence" IS NULL OR "qualification_results"."title_fit_confidence" BETWEEN 0 AND 100),
	CONSTRAINT "qualification_company_no_fit_skips_title" CHECK ("qualification_results"."company_fit_status" <> 'no_fit' OR ("qualification_results"."title_fit_status" IS NULL AND "qualification_results"."title_fit_reason" IS NULL AND "qualification_results"."title_fit_confidence" IS NULL AND "qualification_results"."title_prompt_version_id" IS NULL)),
	CONSTRAINT "qualification_title_eval_has_prompt" CHECK ("qualification_results"."title_fit_status" IS NULL OR "qualification_results"."title_fit_status" = 'skipped' OR "qualification_results"."title_prompt_version_id" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "campaign_files" ADD CONSTRAINT "campaign_files_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icp_profiles" ADD CONSTRAINT "icp_profiles_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "icp_profiles" ADD CONSTRAINT "icp_profiles_source_file_id_campaign_files_id_fk" FOREIGN KEY ("source_file_id") REFERENCES "public"."campaign_files"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "leads" ADD CONSTRAINT "leads_source_file_id_campaign_files_id_fk" FOREIGN KEY ("source_file_id") REFERENCES "public"."campaign_files"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processing_checkpoints" ADD CONSTRAINT "processing_checkpoints_processing_job_id_processing_jobs_id_fk" FOREIGN KEY ("processing_job_id") REFERENCES "public"."processing_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processing_errors" ADD CONSTRAINT "processing_errors_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processing_errors" ADD CONSTRAINT "processing_errors_processing_job_id_processing_jobs_id_fk" FOREIGN KEY ("processing_job_id") REFERENCES "public"."processing_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processing_errors" ADD CONSTRAINT "processing_errors_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "processing_jobs" ADD CONSTRAINT "processing_jobs_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_versions" ADD CONSTRAINT "prompt_versions_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "prompt_versions" ADD CONSTRAINT "prompt_versions_source_icp_profile_id_icp_profiles_id_fk" FOREIGN KEY ("source_icp_profile_id") REFERENCES "public"."icp_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD CONSTRAINT "qualification_results_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD CONSTRAINT "qualification_results_processing_job_id_processing_jobs_id_fk" FOREIGN KEY ("processing_job_id") REFERENCES "public"."processing_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD CONSTRAINT "qualification_results_company_prompt_version_id_prompt_versions_id_fk" FOREIGN KEY ("company_prompt_version_id") REFERENCES "public"."prompt_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD CONSTRAINT "qualification_results_title_prompt_version_id_prompt_versions_id_fk" FOREIGN KEY ("title_prompt_version_id") REFERENCES "public"."prompt_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "campaign_files_campaign_created_idx" ON "campaign_files" USING btree ("campaign_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "campaign_files_storage_object_unique" ON "campaign_files" USING btree ("storage_provider","object_key");--> statement-breakpoint
CREATE INDEX "campaigns_status_created_idx" ON "campaigns" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "icp_profiles_campaign_created_idx" ON "icp_profiles" USING btree ("campaign_id","created_at");--> statement-breakpoint
CREATE INDEX "icp_profiles_source_file_idx" ON "icp_profiles" USING btree ("source_file_id");--> statement-breakpoint
CREATE INDEX "leads_campaign_created_idx" ON "leads" USING btree ("campaign_id","created_at","id");--> statement-breakpoint
CREATE INDEX "leads_campaign_status_created_idx" ON "leads" USING btree ("campaign_id","ingestion_status","created_at");--> statement-breakpoint
CREATE INDEX "leads_source_file_row_idx" ON "leads" USING btree ("source_file_id","source_row_number");--> statement-breakpoint
CREATE INDEX "leads_normalized_email_idx" ON "leads" USING btree ("campaign_id","normalized_email");--> statement-breakpoint
CREATE INDEX "leads_email_domain_idx" ON "leads" USING btree ("campaign_id","email_domain");--> statement-breakpoint
CREATE INDEX "leads_company_domain_idx" ON "leads" USING btree ("campaign_id","company_domain");--> statement-breakpoint
CREATE INDEX "processing_checkpoints_stage_idx" ON "processing_checkpoints" USING btree ("stage","updated_at");--> statement-breakpoint
CREATE INDEX "processing_errors_campaign_created_idx" ON "processing_errors" USING btree ("campaign_id","created_at","id");--> statement-breakpoint
CREATE INDEX "processing_errors_job_created_idx" ON "processing_errors" USING btree ("processing_job_id","created_at");--> statement-breakpoint
CREATE INDEX "processing_errors_lead_idx" ON "processing_errors" USING btree ("lead_id");--> statement-breakpoint
CREATE INDEX "processing_errors_campaign_stage_idx" ON "processing_errors" USING btree ("campaign_id","stage");--> statement-breakpoint
CREATE INDEX "processing_jobs_status_created_idx" ON "processing_jobs" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "processing_jobs_campaign_created_idx" ON "processing_jobs" USING btree ("campaign_id","created_at");--> statement-breakpoint
CREATE INDEX "processing_jobs_lease_idx" ON "processing_jobs" USING btree ("status","locked_until");--> statement-breakpoint
CREATE INDEX "processing_jobs_next_retry_idx" ON "processing_jobs" USING btree ("status","next_retry_at");--> statement-breakpoint
CREATE UNIQUE INDEX "prompt_versions_one_active_per_stage" ON "prompt_versions" USING btree ("campaign_id","fit_stage") WHERE "prompt_versions"."is_active" = true;--> statement-breakpoint
CREATE INDEX "prompt_versions_source_icp_idx" ON "prompt_versions" USING btree ("source_icp_profile_id");--> statement-breakpoint
CREATE INDEX "qualification_results_job_status_idx" ON "qualification_results" USING btree ("processing_job_id","final_status");--> statement-breakpoint
CREATE INDEX "qualification_results_final_status_created_idx" ON "qualification_results" USING btree ("final_status","created_at","id");--> statement-breakpoint
CREATE INDEX "qualification_results_company_fit_idx" ON "qualification_results" USING btree ("company_fit_status");--> statement-breakpoint
CREATE INDEX "qualification_results_title_fit_idx" ON "qualification_results" USING btree ("title_fit_status");--> statement-breakpoint
CREATE INDEX "qualification_results_company_prompt_idx" ON "qualification_results" USING btree ("company_prompt_version_id");--> statement-breakpoint
CREATE INDEX "qualification_results_title_prompt_idx" ON "qualification_results" USING btree ("title_prompt_version_id");