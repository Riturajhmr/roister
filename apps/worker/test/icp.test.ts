import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { test } from "node:test";
import { extractedIcpNeedsReview, extractedIcpSchema, type ExtractedIcp } from "@roister/qualification";
import { extractPdfText, OcrUnavailableError, PdfExtractionError } from "../src/icp/pdf-extractor.js";
import { generateIcpPrompts } from "../src/icp/prompts.js";
import { retryTransient } from "../src/icp/llm.js";
import { processIcpExtractionJob } from "../src/icp/process-job.js";

function criterion(text: string, page: number, status: "explicit" | "missing" = "explicit") {
  return { text, status, evidence: status === "explicit" ? text : null, pageReferences: status === "explicit" ? [page] : [], confidence: status === "explicit" ? 0.98 : 0 };
}
const sampleSegmentNames = ["Market Research & Consulting Firms", "SaaS Companies", "Cloud Infrastructure & DevOps", "E-commerce & Shipping", "Franchise-Focused Accounting", "Manufacturing And Wholesale", "Marketing Agencies"];
function sampleIcp(): ExtractedIcp {
  const incomplete = (name: string) => ({ name, detailsAvailable: false, description: null, industries: [], subIndustries: [], employeeRanges: [], countriesAndRegions: [], companyCharacteristics: [], primaryBuyerTitles: [], secondaryBuyerTitles: [], titleExclusions: [], painPoints: [], positiveSignals: [], negativeSignals: [], disqualifyingConditions: [], explicitExclusions: [], missingOrAmbiguous: [criterion("Detailed criteria unavailable in source", 1, "missing")] });
  const detailed = incomplete(sampleSegmentNames[0]!);
  detailed.detailsAvailable = true;
  detailed.description = criterion("Firms offering market insights and consulting services.", 1);
  detailed.industries = [criterion("Professional Services", 1)];
  detailed.subIndustries = [criterion("Consulting", 1), criterion("Market Research & Consulting", 1)];
  detailed.employeeRanges = [criterion("51-100", 2), criterion("101-200", 2)];
  detailed.countriesAndRegions = [criterion("North America", 2), criterion("Europe", 2)];
  detailed.primaryBuyerTitles = [criterion("Chief Marketing Officer", 2), criterion("Director of Sales", 2)];
  detailed.secondaryBuyerTitles = [criterion("VP of Strategy", 2), criterion("Sales Manager", 2)];
  detailed.painPoints = [criterion("High SDR costs reducing profitability", 1), criterion("Inefficient workflows from manual lead qualification", 1), criterion("Low-quality leads affecting advisory efficiency", 1)];
  detailed.positiveSignals = [criterion("Goal to cut costs", 2), criterion("Expanding sales efforts", 2)];
  detailed.negativeSignals = [criterion("Growing in-house SDRs", 2), criterion("Moved to a new platform", 2)];
  detailed.disqualifyingConditions = [criterion("No budget for tech investments", 2), criterion("Relies solely on inbound marketing", 2)];
  return { icpName: criterion("Roister Ideal Customer Profile", 1), sourceVersion: "v5", segments: [detailed, ...sampleSegmentNames.slice(1).map(incomplete)], missingOrAmbiguous: [] };
}

test("extracts the actual sample PDF page by page with preserved page boundaries", async () => {
  const bytes = new Uint8Array(await readFile(new URL("../../../reference/icp.pdf", import.meta.url)));
  const pdf = await extractPdfText(bytes);
  assert.equal(pdf.pageCount, 2);
  assert.equal(pdf.likelyScanned, false);
  assert.match(pdf.pages[0]!.text, /Market Research/);
  assert.match(pdf.pages[1]!.text, /51-100|51-100/);
  assert.match(pdf.text, /--- Page 1 ---[\s\S]+--- Page 2 ---/);
});

test("rejects empty and corrupt PDFs", async () => {
  await assert.rejects(extractPdfText(new Uint8Array()), PdfExtractionError);
  await assert.rejects(extractPdfText(new TextEncoder().encode("%PDF-this is not a valid PDF")), PdfExtractionError);
});

test("marks image-only PDFs for review without inventing OCR output", async () => {
  await assert.rejects(extractPdfText(minimalBlankPdf()), OcrUnavailableError);
  const result = await extractPdfText(minimalBlankPdf(), { extract: async (_bytes, count) => Array.from({ length: count }, (_, index) => ({ pageNumber: index + 1, text: "OCR recovered text" })) });
  assert.equal(result.likelyScanned, true);
  assert.equal(result.pages[0]!.text, "OCR recovered text");
});

test("validates extracted ICP, preserves seven segments, and flags missing criteria", () => {
  const parsed = extractedIcpSchema.parse(sampleIcp());
  assert.deepEqual(parsed.segments.map((segment) => segment.name), sampleSegmentNames);
  assert.deepEqual(parsed.segments.slice(1).map((segment) => segment.detailsAvailable), [false, false, false, false, false, false]);
  assert.equal(extractedIcpNeedsReview(parsed), true);
  assert.throws(() => extractedIcpSchema.parse({ segments: [{ name: "invalid" }] }));
});

test("generates distinct company and title prompt templates from explicit evidence only", () => {
  const prompts = generateIcpPrompts(sampleIcp());
  assert.notEqual(prompts.company_fit, prompts.title_fit);
  assert.match(prompts.company_fit, /Never use a person's job title/);
  assert.match(prompts.title_fit, /Do not re-evaluate company fit/);
  assert.match(prompts.title_fit, /use company-level criteria or a company-fit decision as title-level evidence/);
  assert.match(prompts.title_fit, /"missing_information"/);
  assert.match(prompts.company_fit, /"North America"/);
  assert.doesNotMatch(prompts.company_fit, /Chief Marketing Officer/);
  assert.doesNotMatch(prompts.title_fit, /North America|Professional Services|51-100/);
  assert.match(prompts.title_fit, /Director of Sales/);
  assert.match(prompts.company_fit, /needs_review/);
  assert.doesNotMatch(prompts.company_fit, /"SaaS Companies"[\s\S]{0,130}"employeeRanges"/);
});

test("retries transient LLM errors and stops after success", async () => {
  let calls = 0;
  const value = await retryTransient(async () => { calls++; if (calls < 3) { const error = new Error("rate limit") as Error & { retryable: boolean }; error.retryable = true; throw error; } return "ok"; }, 3, async () => undefined);
  assert.equal(value, "ok");
  assert.equal(calls, 3);
});

test("processes reference/icp.pdf through extraction and mock structured LLM persistence", async () => {
  const bytes = new Uint8Array(await readFile(new URL("../../../reference/icp.pdf", import.meta.url)));
  let saved: Record<string, unknown> | undefined;
  await processIcpExtractionJob({ id: "job-1", campaign_id: "campaign-1", idempotency_key: "icp-extraction:00000000-0000-4000-8000-000000000001" }, "worker-1", {
    getSource: async () => ({ fileSize: bytes.length, objectKey: "private/icp.pdf" }) as never,
    getStream: async () => createReadStream(new URL("../../../reference/icp.pdf", import.meta.url)),
    closeStorage: () => undefined,
    llm: { providerName: "mock", modelName: "deterministic-sample-fixture", extract: async ({ pages }) => { assert.equal(pages.length, 2); return sampleIcp(); } },
    persist: async (input) => { saved = input as unknown as Record<string, unknown>; return "profile-1"; },
    renew: async () => true,
  });
  assert.ok(saved);
  assert.equal(saved.status, "needs_review");
  assert.match(String(saved.sourceText), /No budget for tech investments/);
  const criteria = saved.criteria as ExtractedIcp;
  assert.deepEqual(criteria.segments.map((segment) => segment.name), sampleSegmentNames);
  const pdf = await extractPdfText(bytes);
  const supported = (value: unknown): boolean => {
    if (Array.isArray(value)) return value.every(supported);
    if (!value || typeof value !== "object") return true;
    if ("status" in value && (value as Criterion).status === "explicit") {
      const item = value as Criterion;
      const normalize = (text: string) => text.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      return Boolean(item.evidence && item.pageReferences.some((page) => normalize(pdf.pages.find((sourcePage) => sourcePage.pageNumber === page)?.text ?? "").includes(normalize(item.evidence!))));
    }
    return Object.values(value).every(supported);
  };
  assert.equal(supported(criteria), true);
  assert.equal((saved.prompts as ReturnType<typeof generateIcpPrompts>).company_fit.includes("North America"), true);
  assert.equal((saved.prompts as ReturnType<typeof generateIcpPrompts>).title_fit.includes("Director of Sales"), true);
  assert.equal((saved.providerName), "mock");
});

function minimalBlankPdf() {
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << >> /Contents 4 0 R >>", "<< /Length 0 >>\nstream\n\nendstream"];
  let source = "%PDF-1.4\n";
  const offsets = [0];
  for (let index = 0; index < objects.length; index++) { offsets.push(new TextEncoder().encode(source).length); source += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`; }
  const xref = new TextEncoder().encode(source).length;
  source += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(source);
}
