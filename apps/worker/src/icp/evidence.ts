import type { ExtractedIcp } from "@roister/qualification";

function normalized(value: string) { return value.toLocaleLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim(); }

export function verifyIcpEvidence(profile: ExtractedIcp, pages: Array<{ pageNumber: number; text: string }>): ExtractedIcp {
  const pageText = new Map(pages.map((page) => [page.pageNumber, normalized(page.text)]));
  const check = <T extends { status: string; evidence: string | null; pageReferences: number[]; confidence: number }>(criterion: T): T => {
    if (criterion.status !== "explicit") return criterion;
    const quote = criterion.evidence ? normalized(criterion.evidence) : "";
    const supported = quote.length > 0 && criterion.pageReferences.some((page) => pageText.get(page)?.includes(quote));
    return supported ? criterion : { ...criterion, status: "ambiguous", evidence: null, pageReferences: [], confidence: 0 };
  };
  const apply = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(apply);
    if (!value || typeof value !== "object") return value;
    if ("status" in value && "evidence" in value && "pageReferences" in value && "confidence" in value) return check(value as Parameters<typeof check>[0]);
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, apply(item)]));
  };
  return apply(profile) as ExtractedIcp;
}
