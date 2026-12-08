import { createHash } from "node:crypto";
import { companyFitResponseSchema, enforceCompanyFitEvidence, type CompanyFitResponse } from "@roister/qualification";

export const COMPANY_FIELDS = [
  "Company Name", "Organization", "Company Name for Emails", "Company Industry", "Company Industry Tags",
  "Company Employee Count", "Company Size", "Company Location", "Company Country", "Company State", "Company City",
  "Company Description", "Company Product and Services", "Company SEO Description", "Company Website", "Company LinkedIn",
  "Company Annual Revenue", "Company Total Funding",
] as const;

export type CompanyInput = Record<string, string>;
export type CompanyFitLlmAdapter = {
  providerName: string;
  modelName: string;
  evaluateCompany(input: { prompt: string; icp: Record<string, unknown>; company: CompanyInput }): Promise<CompanyFitResponse>;
};

export function buildCompanyInput(rawData: Record<string, unknown>): CompanyInput {
  return Object.fromEntries(COMPANY_FIELDS.flatMap((field) => {
    const value = rawData[field];
    if (typeof value !== "string" || !value.trim()) return [];
    return [[field, value.trim()]];
  }));
}

function normalized(value: string) { return value.toLocaleLowerCase().normalize("NFKC").replace(/\s+/g, " ").trim(); }

export function companyInputFingerprint(input: { campaignId: string; icpProfileId: string; promptVersionId: string; providerName: string; modelName: string; icpProfile?: Record<string, unknown>; company: CompanyInput }) {
  const normalizedCompany = Object.fromEntries(COMPANY_FIELDS.map((field) => [field, input.company[field] ? normalized(input.company[field]!) : ""]));
  const icpVersionFingerprint = input.icpProfile ? createHash("sha256").update(JSON.stringify(input.icpProfile)).digest("hex") : input.icpProfileId;
  const identity = JSON.stringify({ campaignId: input.campaignId, icpProfileId: input.icpProfileId, icpVersionFingerprint, promptVersionId: input.promptVersionId, providerName: input.providerName, modelName: input.modelName, company: normalizedCompany });
  return createHash("sha256").update(identity).digest("hex");
}

export function validateCompanyFitResponse(value: unknown, company: CompanyInput): CompanyFitResponse {
  return enforceCompanyFitEvidence(companyFitResponseSchema.parse(value), company);
}

export async function mapConcurrent<T, R>(items: readonly T[], concurrency: number, operation: (item: T, index: number) => Promise<R>) {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 20) throw new Error("COMPANY_FIT_CONCURRENCY must be an integer from 1 through 20.");
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) return;
      results[index] = await operation(items[index]!, index);
    }
  }));
  return results;
}

export function createStartRateLimiter(requestsPerMinute: number, now = () => Date.now(), wait: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))) {
  if (!Number.isInteger(requestsPerMinute) || requestsPerMinute < 1 || requestsPerMinute > 600) throw new Error("LLM_REQUESTS_PER_MINUTE must be an integer from 1 through 600.");
  const interval = 60_000 / requestsPerMinute;
  let nextAllowed = 0;
  let queued = Promise.resolve();
  return async () => {
    let release!: () => void;
    const turn = new Promise<void>((resolve) => { release = resolve; });
    const previous = queued;
    queued = turn;
    await previous;
    try {
      const delay = Math.max(0, nextAllowed - now());
      if (delay) await wait(delay);
      nextAllowed = now() + interval;
    } finally { release(); }
  };
}
