import { createHash } from "node:crypto";

export const FINAL_QUALIFICATION_RULE_VERSION = "1.0.0";
export type FinalDecision = "qualified" | "not_qualified" | "needs_review";
export type FinalEvaluationInput = {
  leadId: string; campaignId: string;
  companyFitStatus: string | null; companyFitReason: string | null; companyFitCurrent: boolean;
  titleFitStatus: string | null; titleFitReason: string | null; titleFitCurrent: boolean;
  validationStatus: string | null; validationReasons: string[] | null; validationCurrent: boolean;
  companyResultId: string | null; titleResultId: string | null; validationResultId: string | null;
  companyPromptVersionId: string; titlePromptVersionId: string; icpProfileId: string;
};
export type FinalEvaluation = { status: FinalDecision; reason: string; failedStages: string[]; fingerprint: string; qualifiedAt: Date | null };

export function evaluateFinalQualification(input: FinalEvaluationInput, evaluatedAt = new Date()): FinalEvaluation {
  const failures: string[] = [];
  const issues: string[] = [];
  const company = input.companyFitCurrent ? input.companyFitStatus : null;
  const title = input.titleFitCurrent ? input.titleFitStatus : null;
  const validation = input.validationCurrent ? input.validationStatus : null;

  if (company === "no_fit") failures.push(`Company fit: ${input.companyFitReason || "current company-fit decision is no fit"}`);
  else if (company !== "fit") issues.push(input.companyFitCurrent ? `Company fit is ${company ?? "missing"}.` : "Current company-fit evidence is missing or stale.");
  else if (title === "no_fit") failures.push(`Title fit: ${input.titleFitReason || "current title-fit decision is no fit"}`);
  else if (title !== "fit") issues.push(input.titleFitCurrent ? `Title fit is ${title ?? "missing"}.` : "Current title-fit evidence is missing or stale.");
  else if (validation === "rejected") failures.push(...(input.validationReasons?.length ? input.validationReasons.map((reason) => `Validation: ${reason}`) : ["Deterministic validation rejected this lead."]));
  else if (validation !== "passed") issues.push(input.validationCurrent ? `Deterministic validation is ${validation ?? "missing"}.` : "Current deterministic validation evidence is missing or stale.");

  const status: FinalDecision = failures.length ? "not_qualified" : issues.length ? "needs_review" : "qualified";
  const failedStages = [
    ...(company !== "fit" ? ["company_fit"] : []),
    ...(company === "fit" && title !== "fit" ? ["title_fit"] : []),
    ...(company === "fit" && title === "fit" && validation !== "passed" ? ["deterministic_validation"] : []),
  ];
  const reason = status === "qualified"
    ? "All current company-fit, title-fit, and deterministic validation checks passed."
    : [...failures, ...issues].join(" ");
  const fingerprint = createHash("sha256").update(JSON.stringify([
    input.campaignId, input.leadId, input.companyPromptVersionId, input.titlePromptVersionId, input.icpProfileId,
    input.companyResultId, input.titleResultId, input.validationResultId, status, reason, FINAL_QUALIFICATION_RULE_VERSION,
  ])).digest("hex");
  return { status, reason, failedStages, fingerprint, qualifiedAt: status === "qualified" ? evaluatedAt : null };
}
