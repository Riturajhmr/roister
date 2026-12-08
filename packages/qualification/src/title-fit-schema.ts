import { z } from "zod";

export const titleFitEvidenceSchema = z.object({
  text: z.string().trim().min(1).max(1000),
  source: z.string().trim().min(1).max(160),
});

export const titleFitResponseSchema = z.object({
  decision: z.enum(["fit", "no_fit", "needs_review"]),
  explanation: z.string().trim().min(1).max(4000),
  evidence: z.array(titleFitEvidenceSchema).max(30),
  missing_information: z.array(z.string().trim().min(1).max(300)).max(50),
  confidence: z.number().min(0).max(1),
});

export type TitleFitResponse = z.infer<typeof titleFitResponseSchema>;

export function parseTitleFitResponse(value: unknown): TitleFitResponse {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    if (record.missing_information === undefined && Array.isArray(record.missingInformation)) return titleFitResponseSchema.parse({ ...record, missing_information: record.missingInformation });
  }
  return titleFitResponseSchema.parse(value);
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`).join(",")}}`;
  return JSON.stringify(value);
}

export function isEligibleTitleFitCandidate(input: { companyFitStatus: string | null | undefined; companyFitPromptVersionId: string | null | undefined; activeCompanyPromptVersionId: string; companyFitIcpProfileId: string | null | undefined; activeIcpProfileId: string; companyFitIcpSnapshot: unknown; activeIcpSnapshot: unknown; companyFitInputFingerprint: string | null | undefined; ingestionStatus: string }) {
  return input.ingestionStatus === "accepted" && input.companyFitStatus === "fit" && input.companyFitPromptVersionId === input.activeCompanyPromptVersionId && input.companyFitIcpProfileId === input.activeIcpProfileId && stableJson(input.companyFitIcpSnapshot) === stableJson(input.activeIcpSnapshot) && typeof input.companyFitInputFingerprint === "string" && /^[a-f0-9]{64}$/i.test(input.companyFitInputFingerprint);
}

export function validateTitleFitEvidence(response: TitleFitResponse, input: Record<string, string>): TitleFitResponse {
  const evidence = response.evidence.filter((item) => {
    const value = input[item.source];
    if (!value) return false;
    return value.toLocaleLowerCase().normalize("NFKC").replace(/\s+/g, " ").includes(item.text.toLocaleLowerCase().normalize("NFKC").replace(/\s+/g, " ").trim());
  });
  if (evidence.length === response.evidence.length && (response.decision === "needs_review" || evidence.length > 0)) return response;
  return {
    ...response,
    decision: "needs_review",
    explanation: `${response.explanation} The cited title evidence was insufficiently supported by supplied lead fields.`,
    evidence,
    missing_information: [...new Set([...response.missing_information, "Supporting job-title evidence"])],
  };
}
