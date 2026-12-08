CREATE TYPE "public"."cleanup_status" AS ENUM('pending', 'passed', 'needs_review', 'error');--> statement-breakpoint
CREATE TYPE "public"."deterministic_validation_status" AS ENUM('pending', 'passed', 'rejected', 'needs_review', 'error');--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "original_company_domain" text;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "normalized_company_domain" text;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "deterministic_validation_status" "deterministic_validation_status" DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "deterministic_validation_reasons" jsonb;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "personal_email_check_reason" text;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "domain_match_reason" text;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "person_name_cleanup_status" "cleanup_status" DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "person_name_cleanup_reason" text;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "company_name_cleanup_status" "cleanup_status" DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "company_name_cleanup_reason" text;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "original_company_domain" text;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "normalized_company_domain" text;--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "validation_version" varchar(40);--> statement-breakpoint
ALTER TABLE "qualification_results" ADD COLUMN "validated_at" timestamp with time zone;