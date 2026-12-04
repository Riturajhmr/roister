import { z } from "zod";

export const evidenceCriterionSchema = z.object({
  text: z.string().min(1),
  status: z.enum(["explicit", "interpretation", "missing", "ambiguous"]),
  evidence: z.string().nullable(),
  pageReferences: z.array(z.number().int().positive()),
  confidence: z.number().min(0).max(1),
});

export const icpSegmentSchema = z.object({
  name: z.string().min(1),
  detailsAvailable: z.boolean(),
  description: evidenceCriterionSchema.nullable(),
  industries: z.array(evidenceCriterionSchema),
  subIndustries: z.array(evidenceCriterionSchema),
  employeeRanges: z.array(evidenceCriterionSchema),
  countriesAndRegions: z.array(evidenceCriterionSchema),
  companyCharacteristics: z.array(evidenceCriterionSchema),
  primaryBuyerTitles: z.array(evidenceCriterionSchema),
  secondaryBuyerTitles: z.array(evidenceCriterionSchema),
  titleExclusions: z.array(evidenceCriterionSchema),
  painPoints: z.array(evidenceCriterionSchema),
  positiveSignals: z.array(evidenceCriterionSchema),
  negativeSignals: z.array(evidenceCriterionSchema),
  disqualifyingConditions: z.array(evidenceCriterionSchema),
  explicitExclusions: z.array(evidenceCriterionSchema),
  missingOrAmbiguous: z.array(evidenceCriterionSchema),
});

export const extractedIcpSchema = z.object({
  icpName: evidenceCriterionSchema.nullable(),
  segments: z.array(icpSegmentSchema).min(1),
  sourceVersion: z.string().nullable(),
  missingOrAmbiguous: z.array(evidenceCriterionSchema),
});

export type ExtractedIcp = z.infer<typeof extractedIcpSchema>;

export function extractedIcpNeedsReview(profile: ExtractedIcp) {
  const hasLowQualityCriterion = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.some(hasLowQualityCriterion);
    if (!value || typeof value !== "object") return false;
    if ("status" in value) {
      const criterion = value as { status?: unknown; confidence?: unknown };
      if (criterion.status === "missing" || criterion.status === "ambiguous" || (typeof criterion.confidence === "number" && criterion.confidence < 0.6)) return true;
    }
    return Object.values(value).some(hasLowQualityCriterion);
  };
  return profile.segments.some((segment) => !segment.detailsAvailable) || hasLowQualityCriterion(profile);
}
