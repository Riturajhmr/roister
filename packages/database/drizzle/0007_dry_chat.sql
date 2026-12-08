ALTER TABLE "company_fit_cache" ADD COLUMN "icp_snapshot" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "company_fit_icp_snapshot" jsonb;