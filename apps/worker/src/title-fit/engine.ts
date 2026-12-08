import { createHash } from "node:crypto";
import { titleFitResponseSchema, validateTitleFitEvidence, type TitleFitResponse } from "@roister/qualification";

export const TITLE_FIT_EVALUATOR_VERSION = "title-fit-v1";
export const PERSON_FIELDS = [
  "Title", "Job Title", "Seniority", "Department", "Job Function", "Function", "LinkedIn Headline", "LinkedIn About", "Person Summary", "LinkedIn",
] as const;

export type PersonInput = Record<string, string>;
export type TitleFitLlmAdapter = {
  providerName: string;
  modelName: string;
  evaluateTitle(input: { prompt: string; icp: Record<string, unknown>; person: PersonInput }): Promise<TitleFitResponse>;
};

export function buildPersonInput(rawData: Record<string, unknown>): PersonInput {
  return Object.fromEntries(PERSON_FIELDS.flatMap((field) => {
    const value = rawData[field];
    return typeof value === "string" && value.trim() ? [[field, value.trim()]] : [];
  }));
}

export function titleFitFingerprint(input: { campaignId: string; icpProfileId: string; icpProfile: Record<string, unknown>; promptVersionId: string; person: PersonInput; providerName: string; modelName: string }) {
  const normalizedPerson = Object.fromEntries(PERSON_FIELDS.map((field) => [field, input.person[field]?.toLocaleLowerCase().normalize("NFKC").replace(/\s+/g, " ").trim() ?? ""]));
  const icpContentHash = createHash("sha256").update(JSON.stringify(input.icpProfile)).digest("hex");
  const identity = JSON.stringify({ evaluatorVersion: TITLE_FIT_EVALUATOR_VERSION, campaignId: input.campaignId, icpProfileId: input.icpProfileId, icpContentHash, promptVersionId: input.promptVersionId, providerName: input.providerName, modelName: input.modelName, person: normalizedPerson });
  return createHash("sha256").update(identity).digest("hex");
}

export function validateTitleFitResponse(value: unknown, person: PersonInput): TitleFitResponse {
  return validateTitleFitEvidence(titleFitResponseSchema.parse(value), person);
}
