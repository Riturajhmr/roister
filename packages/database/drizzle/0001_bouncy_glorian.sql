ALTER TABLE "processing_errors" DROP CONSTRAINT "processing_errors_processing_job_id_processing_jobs_id_fk";
--> statement-breakpoint
ALTER TABLE "processing_errors" ALTER COLUMN "processing_job_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "processing_errors" ADD CONSTRAINT "processing_errors_processing_job_id_processing_jobs_id_fk" FOREIGN KEY ("processing_job_id") REFERENCES "public"."processing_jobs"("id") ON DELETE cascade ON UPDATE no action;