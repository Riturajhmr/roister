import type { LeadProcessingStatus } from "@roister/shared";
export * from "./icp-schema.js";
export * from "./company-fit-schema.js";
export * from "./title-fit-schema.js";

export const isEligibleForTitleFit = (companyFitStatus: string) => companyFitStatus === "fit";

export interface IcpExtractionInput {
  documentText: string;
}

export interface IcpExtractionResult {
  criteria: unknown;
  model: string;
  sourceVersion?: string;
}

export interface CompanyFitInput {
  companyName: string;
  companyContext: Record<string, unknown>;
  prompt: string;
}

export interface FitEvaluation {
  fits: boolean;
  reason: string;
}

export interface TitleFitInput {
  title: string;
  prompt: string;
}

export interface QualificationResult {
  companyFit: FitEvaluation;
  titleFit: FitEvaluation | null;
  finalStatus: LeadProcessingStatus;
  rejectionReasons: string[];
}
