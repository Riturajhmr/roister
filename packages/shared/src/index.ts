import { z } from "zod";

export const campaignStatuses = ["draft", "uploading", "queued", "processing", "completed", "failed"] as const;
export type CampaignStatus = (typeof campaignStatuses)[number];
export const campaignStatusSchema = z.enum(campaignStatuses);

export const jobStatuses = ["queued", "running", "retrying", "completed", "failed", "cancelled"] as const;
export type JobStatus = (typeof jobStatuses)[number];
export const jobStatusSchema = z.enum(jobStatuses);

export const processingStages = ["import", "clean", "company_fit", "title_fit", "finalize"] as const;
export type ProcessingStage = (typeof processingStages)[number];
export const processingStageSchema = z.enum(processingStages);

export const leadProcessingStatuses = ["pending", "dropped", "company_no_fit", "title_no_fit", "qualified", "error"] as const;
export type LeadProcessingStatus = (typeof leadProcessingStatuses)[number];
export const leadProcessingStatusSchema = z.enum(leadProcessingStatuses);

export const campaignNameSchema = z.string().trim().min(1).max(120);
