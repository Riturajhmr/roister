CREATE TABLE "title_fit_cache" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"processing_job_id" uuid NOT NULL,
	"input_fingerprint" varchar(64) NOT NULL,
	"prompt_version_id" uuid NOT NULL,
	"icp_profile_id" uuid NOT NULL,
	"icp_snapshot" jsonb NOT NULL,
	"person_input" jsonb NOT NULL,
	"status" "fit_evaluation_status" NOT NULL,
	"explanation" text NOT NULL,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"missing_information" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"confidence" integer NOT NULL,
	"provider_name" varchar(100) NOT NULL,
	"model_name" varchar(160) NOT NULL,
	"llm_call" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "title_fit_cache_campaign_fingerprint_unique" UNIQUE("campaign_id","input_fingerprint"),
	CONSTRAINT "title_fit_cache_status_result_only" CHECK ("title_fit_cache"."status" IN ('fit', 'no_fit', 'needs_review', 'error')),
	CONSTRAINT "title_fit_cache_confidence_range" CHECK ("title_fit_cache"."confidence" BETWEEN 0 AND 100),
	CONSTRAINT "title_fit_cache_fingerprint_length" CHECK (length("title_fit_cache"."input_fingerprint") = 64)
);
--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "title_fit_icp_profile_id" uuid;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "title_fit_icp_snapshot" jsonb;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "title_fit_evidence" jsonb;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "title_fit_missing_information" jsonb;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "title_fit_input_fingerprint" varchar(64);--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "title_fit_metadata" jsonb;--> statement-breakpoint
ALTER TABLE "title_fit_cache" ADD CONSTRAINT "title_fit_cache_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title_fit_cache" ADD CONSTRAINT "title_fit_cache_processing_job_id_processing_jobs_id_fk" FOREIGN KEY ("processing_job_id") REFERENCES "public"."processing_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title_fit_cache" ADD CONSTRAINT "title_fit_cache_prompt_version_id_prompt_versions_id_fk" FOREIGN KEY ("prompt_version_id") REFERENCES "public"."prompt_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "title_fit_cache" ADD CONSTRAINT "title_fit_cache_icp_profile_id_icp_profiles_id_fk" FOREIGN KEY ("icp_profile_id") REFERENCES "public"."icp_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "title_fit_cache_versions_idx" ON "title_fit_cache" USING btree ("prompt_version_id","icp_profile_id");--> statement-breakpoint
ALTER TABLE "qualification_results" ADD CONSTRAINT "qualification_results_title_fit_icp_profile_id_icp_profiles_id_fk" FOREIGN KEY ("title_fit_icp_profile_id") REFERENCES "public"."icp_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD CONSTRAINT "qualification_title_icp_snapshot_required" CHECK ("qualification_results"."title_fit_status" IS NULL OR "qualification_results"."title_fit_icp_profile_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "qualification_results" ADD CONSTRAINT "qualification_title_fingerprint_valid" CHECK ("qualification_results"."title_fit_input_fingerprint" IS NULL OR length("qualification_results"."title_fit_input_fingerprint") = 64);