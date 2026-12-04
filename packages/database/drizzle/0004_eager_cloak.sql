ALTER TYPE "public"."icp_extraction_status" ADD VALUE 'needs_review' BEFORE 'failed';--> statement-breakpoint
ALTER TABLE "icp_profiles" ADD COLUMN "source_text" text;--> statement-breakpoint
ALTER TABLE "icp_profiles" ADD COLUMN "extraction_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "icp_profiles" ADD COLUMN "provider_name" varchar(100);--> statement-breakpoint
ALTER TABLE "prompt_versions" ADD COLUMN "provider_name" varchar(100);--> statement-breakpoint
ALTER TABLE "prompt_versions" ADD COLUMN "model_name" varchar(160);--> statement-breakpoint
ALTER TABLE "prompt_versions" ADD COLUMN "generation_key" varchar(255);--> statement-breakpoint
CREATE UNIQUE INDEX "icp_profiles_source_file_unique" ON "icp_profiles" USING btree ("source_file_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prompt_versions_generation_key_unique" ON "prompt_versions" USING btree ("generation_key") WHERE "prompt_versions"."generation_key" IS NOT NULL;