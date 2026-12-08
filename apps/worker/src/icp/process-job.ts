import { failIcpExtraction, getIcpSource, markIcpNeedsReview, persistIcpExtraction, renewProcessingJobLease } from "@roister/database";
import { createS3Storage, getStorageConfig } from "@roister/storage";
import { extractedIcpNeedsReview, extractedIcpSchema } from "@roister/qualification";
import { configuredOcrAdapter, extractPdfText, OcrUnavailableError } from "./pdf-extractor.js";
import { createIcpLlmAdapter, retryTransient, type IcpLlmAdapter } from "./llm.js";
import { getLlmStartRateLimiter } from "../llm-rate-limit.js";
import { generateIcpPrompts } from "./prompts.js";
import { verifyIcpEvidence } from "./evidence.js";

export const ICP_EXTRACTION_LEASE_SECONDS = 180;
type ClaimedJob = { id: string; campaign_id: string; idempotency_key: string };
export type IcpJobDependencies = {
  getSource: typeof getIcpSource;
  getStream(key: string): Promise<AsyncIterable<Uint8Array>>;
  closeStorage(): void;
  llm?: IcpLlmAdapter;
  extract(bytes: Uint8Array): ReturnType<typeof extractPdfText>;
  persist: typeof persistIcpExtraction;
  needsReview: typeof markIcpNeedsReview;
  renew: typeof renewProcessingJobLease;
};

function sourceFileIdFor(job: ClaimedJob) {
  const match = /^icp-extraction:([0-9a-f-]{36})$/i.exec(job.idempotency_key);
  if (!match) throw new Error("Processing job does not reference an ICP PDF source file.");
  return match[1]!;
}

export async function processIcpExtractionJob(job: ClaimedJob, workerId: string, overrides?: Partial<IcpJobDependencies>) {
  const sourceFileId = sourceFileIdFor(job);
  const storage = overrides?.getStream ? undefined : createS3Storage(getStorageConfig());
  const dependencies: IcpJobDependencies = {
    getSource: getIcpSource, getStream: (key) => storage!.getStream(key), closeStorage: () => storage?.close(),
    llm: overrides?.llm ?? createIcpLlmAdapter(), extract: (bytes) => extractPdfText(bytes, configuredOcrAdapter()),
    persist: persistIcpExtraction, needsReview: markIcpNeedsReview, renew: renewProcessingJobLease,
    ...overrides,
  };
  let storageOpened = Boolean(storage);
  let leaseLost = false;
  const heartbeat = setInterval(() => void dependencies.renew(job.id, workerId, ICP_EXTRACTION_LEASE_SECONDS).then((valid) => { if (!valid) leaseLost = true; }).catch(() => { leaseLost = true; }), ICP_EXTRACTION_LEASE_SECONDS * 1000 / 3);
  try {
    const source = await dependencies.getSource(job.campaign_id, sourceFileId);
    if (!source) throw new Error("The uploaded ICP PDF source is missing or unavailable.");
    const bytes = new Uint8Array(source.fileSize);
    let offset = 0;
    for await (const chunk of await dependencies.getStream(source.objectKey)) {
      if (offset + chunk.byteLength > bytes.byteLength) throw new Error("Stored PDF exceeds its recorded size.");
      bytes.set(chunk, offset); offset += chunk.byteLength;
    }
    if (offset !== bytes.byteLength) throw new Error("Stored PDF size does not match its database record.");
    const pdf = await dependencies.extract(bytes);
    if (leaseLost) return;
    if (!dependencies.llm) {
      await dependencies.needsReview({ jobId: job.id, campaignId: job.campaign_id, sourceFileId, workerId, error: "PDF text was extracted, but no LLM provider and model are configured for structured ICP extraction.", metadata: { pageCount: pdf.pageCount, characterCount: pdf.characterCount, likelyScanned: pdf.likelyScanned, ocrUsed: pdf.ocrUsed, providerName: null, modelName: null }, sourceText: pdf.text });
      return;
    }
    const rateLimit = getLlmStartRateLimiter(configInteger(process.env.LLM_REQUESTS_PER_MINUTE, 60, 1, 600));
    const criteria = verifyIcpEvidence(extractedIcpSchema.parse(await retryTransient(async () => { await rateLimit(); return dependencies.llm!.extract({ pages: pdf.pages }); })), pdf.pages);
    if (leaseLost) return;
    const prompts = generateIcpPrompts(criteria);
    await dependencies.persist({ jobId: job.id, campaignId: job.campaign_id, sourceFileId, workerId, sourceText: pdf.text, metadata: { pageCount: pdf.pageCount, characterCount: pdf.characterCount, likelyScanned: pdf.likelyScanned, ocrUsed: pdf.ocrUsed }, criteria, status: extractedIcpNeedsReview(criteria) ? "needs_review" : "completed", providerName: dependencies.llm.providerName, modelName: dependencies.llm.modelName, prompts });
  } catch (error) {
    if (error instanceof OcrUnavailableError) {
      await dependencies.needsReview({ jobId: job.id, campaignId: job.campaign_id, sourceFileId, workerId, error: error.message, metadata: { ocrAvailable: false, pageCount: error.pageCount, characterCount: error.characterCount }, sourceText: error.extractedText });
      return;
    }
    throw error;
  } finally { clearInterval(heartbeat); if (storageOpened) dependencies.closeStorage(); }
}

function configInteger(value: string | undefined, fallback: number, min: number, max: number) {
  if (!value) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) throw new Error("LLM_REQUESTS_PER_MINUTE must be an integer from 1 through 600.");
  return parsed;
}

export async function recordIcpExtractionFailure(job: ClaimedJob, workerId: string, error: unknown) {
  const retryable = error instanceof Error && "retryable" in error && error.retryable === true;
  return failIcpExtraction(job.id, job.campaign_id, workerId, error instanceof Error ? error.message : "ICP extraction failed.", retryable);
}
