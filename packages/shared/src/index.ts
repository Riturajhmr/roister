import { z } from "zod";

export const campaignStatuses = ["draft", "uploading", "ready", "queued", "processing", "completed", "failed", "paused"] as const;
export type CampaignStatus = (typeof campaignStatuses)[number];
export const campaignStatusSchema = z.enum(campaignStatuses);

export const jobStatuses = ["queued", "running", "retrying", "completed", "failed", "cancelled"] as const;
export type JobStatus = (typeof jobStatuses)[number];
export const jobStatusSchema = z.enum(jobStatuses);

export const processingStages = ["icp_extraction", "prompt_generation", "import", "clean", "company_fit", "title_fit", "post_fit", "finalize"] as const;
export type ProcessingStage = (typeof processingStages)[number];
export const processingStageSchema = z.enum(processingStages);

export const leadProcessingStatuses = ["pending", "dropped", "company_no_fit", "title_no_fit", "qualified", "error"] as const;
export type LeadProcessingStatus = (typeof leadProcessingStatuses)[number];
export const leadProcessingStatusSchema = z.enum(leadProcessingStatuses);

export const fitEvaluationStatuses = ["pending", "fit", "no_fit", "needs_review", "skipped", "error"] as const;
export type FitEvaluationStatus = (typeof fitEvaluationStatuses)[number];
export const fitEvaluationStatusSchema = z.enum(fitEvaluationStatuses);

export const deterministicCheckStatuses = ["pending", "passed", "failed", "allowed_company_domain", "not_applicable", "error"] as const;
export type DeterministicCheckStatus = (typeof deterministicCheckStatuses)[number];
export const deterministicCheckStatusSchema = z.enum(deterministicCheckStatuses);

export const finalQualificationStatuses = ["pending", "qualified", "rejected", "needs_review", "error"] as const;
export type FinalQualificationStatus = (typeof finalQualificationStatuses)[number];
export const finalQualificationStatusSchema = z.enum(finalQualificationStatuses);

export const campaignNameSchema = z.string().trim().min(1).max(120);
