CREATE TYPE "public"."final_qualification_decision" AS ENUM('qualified', 'not_qualified', 'needs_review');--> statement-breakpoint
CREATE TABLE "final_qualification_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"lead_id" uuid NOT NULL,
	"processing_job_id" uuid NOT NULL,
	"company_result_id" uuid,
	"title_result_id" uuid,
	"validation_result_id" uuid,
	"company_prompt_version_id" uuid NOT NULL,
	"title_prompt_version_id" uuid NOT NULL,
	"icp_profile_id" uuid NOT NULL,
	"final_status" "final_qualification_decision" NOT NULL,
	"reason" text NOT NULL,
	"failed_stages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rule_version" varchar(40) NOT NULL,
	"qualification_fingerprint" varchar(64) NOT NULL,
	"qualified_at" timestamp with time zone,
	"evaluated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "final_qualification_lead_job_unique" UNIQUE("lead_id","processing_job_id"),
	CONSTRAINT "final_qualification_fingerprint_length" CHECK (length("final_qualification_results"."qualification_fingerprint") = 64)
);
--> statement-breakpoint
ALTER TABLE "final_qualification_results" ADD CONSTRAINT "final_qualification_results_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_qualification_results" ADD CONSTRAINT "final_qualification_results_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_qualification_results" ADD CONSTRAINT "final_qualification_results_processing_job_id_processing_jobs_id_fk" FOREIGN KEY ("processing_job_id") REFERENCES "public"."processing_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_qualification_results" ADD CONSTRAINT "final_qualification_results_company_result_id_qualification_results_id_fk" FOREIGN KEY ("company_result_id") REFERENCES "public"."qualification_results"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_qualification_results" ADD CONSTRAINT "final_qualification_results_title_result_id_qualification_results_id_fk" FOREIGN KEY ("title_result_id") REFERENCES "public"."qualification_results"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_qualification_results" ADD CONSTRAINT "final_qualification_results_validation_result_id_qualification_results_id_fk" FOREIGN KEY ("validation_result_id") REFERENCES "public"."qualification_results"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_qualification_results" ADD CONSTRAINT "final_qualification_results_company_prompt_version_id_prompt_versions_id_fk" FOREIGN KEY ("company_prompt_version_id") REFERENCES "public"."prompt_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_qualification_results" ADD CONSTRAINT "final_qualification_results_title_prompt_version_id_prompt_versions_id_fk" FOREIGN KEY ("title_prompt_version_id") REFERENCES "public"."prompt_versions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "final_qualification_results" ADD CONSTRAINT "final_qualification_results_icp_profile_id_icp_profiles_id_fk" FOREIGN KEY ("icp_profile_id") REFERENCES "public"."icp_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "final_qualification_job_status_idx" ON "final_qualification_results" USING btree ("processing_job_id","final_status");--> statement-breakpoint
CREATE INDEX "final_qualification_campaign_status_idx" ON "final_qualification_results" USING btree ("campaign_id","final_status","lead_id");--> statement-breakpoint
CREATE INDEX "final_qualification_fingerprint_idx" ON "final_qualification_results" USING btree ("campaign_id","qualification_fingerprint");