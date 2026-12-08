ALTER TABLE "company_fit_cache" DROP CONSTRAINT "company_fit_cache_status_result_only";--> statement-breakpoint
ALTER TABLE "company_fit_cache" ALTER COLUMN "icp_snapshot" SET DEFAULT '{}'::jsonb;--> statement-breakpoint
ALTER TABLE "company_fit_cache" ADD CONSTRAINT "company_fit_cache_status_result_only" CHECK ("company_fit_cache"."status" IN ('fit', 'no_fit', 'needs_review', 'error'));