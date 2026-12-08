CREATE TABLE "company_fit_cache" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"processing_job_id" uuid NOT NULL,
	"input_fingerprint" varchar(64) NOT NULL,
	"prompt_version_id" uuid NOT NULL,
	"icp_profile_id" uuid NOT NULL,
	"company_input" jsonb NOT NULL,
	"status" "fit_evaluation_status" NOT NULL,
	"explanation" text NOT NULL,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"missing_information" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"confidence" integer NOT NULL,
	"provider_name" varchar(100) NOT NULL,
	"model_name" varchar(160) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "company_fit_cache_campaign_fingerprint_unique" UNIQUE("campaign_id","input_fingerprint"),
	CONSTRAINT "company_fit_cache_status_result_only" CHECK ("company_fit_cache"."status" IN ('fit', 'no_fit', 'needs_review')),
	CONSTRAINT "company_fit_cache_confidence_range" CHECK ("company_fit_cache"."confidence" BETWEEN 0 AND 100),
	CONSTRAINT "company_fit_cache_fingerprint_length" CHECK (length("company_fit_cache"."input_fingerprint") = 64)
);
--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "company_fit_icp_profile_id" uuid;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "company_fit_evidence" jsonb;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "company_fit_missing_information" jsonb;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "company_fit_input_fingerprint" varchar(64);--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "company_fit_metadata" jsonb;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "provider_name" varchar(100);--> statement-breakpoint
ALTER TABLE "company_fit_cache" ADD CONSTRAINT "company_fit_cache_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_fit_cache" ADD CONSTRAINT "company_fit_cache_processing_job_id_processing_jobs_id_fk" FOREIGN KEY ("processing_job_id") REFERENCES "public"."processing_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_fit_cache" ADD CONSTRAINT "company_fit_cache_prompt_version_id_prompt_versions_id_fk" FOREIGN KEY ("prompt_version_id") REFERENCES "public"."prompt_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_fit_cache" ADD CONSTRAINT "company_fit_cache_icp_profile_id_icp_profiles_id_fk" FOREIGN KEY ("icp_profile_id") REFERENCES "public"."icp_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "company_fit_cache_versions_idx" ON "company_fit_cache" USING btree ("prompt_version_id","icp_profile_id");--> statement-breakpoint
ALTER TABLE "qualification_results" ADD CONSTRAINT "qualification_results_company_fit_icp_profile_id_icp_profiles_id_fk" FOREIGN KEY ("company_fit_icp_profile_id") REFERENCES "public"."icp_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD CONSTRAINT "qualification_title_fit_requires_company_fit" CHECK ("qualification_results"."title_fit_status" IS NULL OR "qualification_results"."company_fit_status" = 'fit');--> statement-breakpoint
ALTER TABLE "qualification_results" ADD CONSTRAINT "qualification_company_icp_snapshot_required" CHECK ("qualification_results"."company_fit_status" = 'pending' OR "qualification_results"."company_fit_icp_profile_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "qualification_results" ADD CONSTRAINT "qualification_company_fingerprint_valid" CHECK ("qualification_results"."company_fit_input_fingerprint" IS NULL OR length("qualification_results"."company_fit_input_fingerprint") = 64);