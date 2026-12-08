import { z } from "zod";

export const companyFitEvidenceSchema = z.object({
  field: z.string().min(1),
  value: z.string().min(1),
  relevance: z.string().min(1),
});

export const companyFitResponseSchema = z.object({
  status: z.enum(["fit", "no_fit", "needs_review"]),
  explanation: z.string().trim().min(1).max(4000),
  evidence: z.array(companyFitEvidenceSchema).max(30),
  missing_information: z.array(z.string().trim().min(1).max(300)).max(50),
  confidence: z.number().min(0).max(1),
});

export type CompanyFitResponse = z.infer<typeof companyFitResponseSchema>;

export function enforceCompanyFitEvidence(response: CompanyFitResponse, input: Record<string, string>): CompanyFitResponse {
  const supported = response.evidence.every((item) => {
    const source = input[item.field];
    if (!source) return false;
    const normalizedSource = source.toLocaleLowerCase().normalize("NFKC").replace(/\s+/g, " ").trim();
    const normalizedValue = item.value.toLocaleLowerCase().normalize("NFKC").replace(/\s+/g, " ").trim();
    return normalizedValue.length > 0 && normalizedSource.includes(normalizedValue);
  });
  if (supported && (response.status === "needs_review" || response.evidence.length > 0)) return response;
  return {
    ...response,
    status: "needs_review",
    explanation: `${response.explanation} The cited evidence was insufficiently supported by supplied company fields.`,
    evidence: supported ? response.evidence : response.evidence.filter((item) => input[item.field]?.toLocaleLowerCase().includes(item.value.toLocaleLowerCase())),
    missing_information: [...new Set([...response.missing_information, ...(response.evidence.length ? [] : ["Supporting company evidence"])])],
  };
}
