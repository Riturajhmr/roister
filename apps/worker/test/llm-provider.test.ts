import assert from "node:assert/strict";
import test from "node:test";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { extractedIcpSchema } from "@roister/qualification";
import { getLlmConfiguration } from "../src/llm-config.js";
import { createAnthropicCompanyFitAdapter, createAnthropicIcpAdapter, createAnthropicIcpJsonSchema, createAnthropicTitleFitAdapter, createCompanyFitLlmAdapter, createIcpLlmAdapter, createOpenAiIcpAdapter, createTitleFitLlmAdapter, normalizeAnthropicIcpResponse, retryTransient } from "../src/icp/llm.js";
import { validateCompanyFitResponse } from "../src/company-fit/engine.js";
import { validateTitleFitResponse } from "../src/title-fit/engine.js";
import { verifyIcpEvidence } from "../src/icp/evidence.js";

const validIcp = {
  icpName: null,
  segments: [{ name: "Segment A", detailsAvailable: false, description: null, industries: [], subIndustries: [], employeeRanges: [], countriesAndRegions: [], companyCharacteristics: [], primaryBuyerTitles: [], secondaryBuyerTitles: [], titleExclusions: [], painPoints: [], positiveSignals: [], negativeSignals: [], disqualifyingConditions: [], explicitExclusions: [], missingOrAmbiguous: [] }],
  sourceVersion: null,
  missingOrAmbiguous: [],
};
const companyResult = { status: "fit", explanation: "Consulting company.", evidence: [{ field: "Company Industry", value: "Consulting", relevance: "Matches target." }], missing_information: [], confidence: 0.9 };
const titleResult = { decision: "fit", explanation: "Director is a target buyer.", evidence: [{ text: "Director", source: "Title" }], missing_information: [], confidence: 0.9 };

function expandedUnionParameterCount(schema: Record<string, unknown>) {
  const defs = schema.$defs as Record<string, unknown>;
  const count = (node: unknown): number => {
    if (Array.isArray(node)) return node.reduce((sum, child) => sum + count(child), 0);
    if (!node || typeof node !== "object") return 0;
    const value = node as Record<string, unknown>;
    if (typeof value.$ref === "string") {
      const name = value.$ref.split("/").at(-1)!;
      return count(defs[name]);
    }
    return (Array.isArray(value.anyOf) ? 1 : 0) + (Array.isArray(value.type) ? 1 : 0)
      + Object.values(value).reduce((sum, child) => sum + count(child), 0);
  };
  const { $defs: _defs, ...root } = schema;
  return count(root);
}

function changeEvidence(profile: unknown, evidence: string | null): unknown {
  if (Array.isArray(profile)) return profile.map((item) => changeEvidence(item, evidence));
  if (!profile || typeof profile !== "object") return profile;
  return Object.fromEntries(Object.entries(profile).map(([key, value]) => [
    key,
    key === "evidence" ? evidence : changeEvidence(value, evidence),
  ]));
}

test("Anthropic ICP wire schema changes only evidence nullability and stays below the union limit", () => {
  const original = zodOutputFormat(extractedIcpSchema).schema;
  const wire = createAnthropicIcpJsonSchema();
  assert.equal(expandedUnionParameterCount(wire), 3);
  assert.ok(expandedUnionParameterCount(wire) < 16);
  assert.deepEqual(wire.required, original.required);
  const criterion = (wire.$defs as Record<string, Record<string, unknown>>).__schema0;
  assert.deepEqual(criterion.required, ["text", "status", "evidence", "pageReferences", "confidence"]);
  const evidence = (criterion.properties as Record<string, Record<string, unknown>>).evidence;
  assert.equal(evidence.type, "string");
  assert.equal(Array.isArray(evidence.type), false);
  const restored = structuredClone(wire) as Record<string, unknown>;
  const restoredCriterion = (restored.$defs as Record<string, Record<string, unknown>>).__schema0;
  ((restoredCriterion.properties as Record<string, Record<string, unknown>>).evidence).type = ["string", "null"];
  assert.deepEqual(restored, original);
});

test("Anthropic ICP response normalization round-trips null and preserves evidence text", () => {
  const input = { criterion: { evidence: "", text: "unchanged" }, nested: [{ evidence: "  Real quote.  " }] };
  assert.deepEqual(normalizeAnthropicIcpResponse(input), {
    criterion: { evidence: null, text: "unchanged" }, nested: [{ evidence: "  Real quote.  " }],
  });
  assert.deepEqual(normalizeAnthropicIcpResponse(changeEvidence(validIcp, "")), validIcp);
});

function anthropicFetch(result: unknown, status = 200, headers: Record<string, string> = {}) {
  let requestBody: Record<string, unknown> | undefined;
  let calls = 0;
  const fetchImpl: typeof fetch = async (_input, init) => {
    calls++;
    requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
    const body = status === 200
      ? { id: "msg_test", type: "message", role: "assistant", model: "claude-test", content: [{ type: "text", text: typeof result === "string" ? result : JSON.stringify(result) }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } }
      : { type: "error", error: { type: "rate_limit_error", message: "rate limited" }, request_id: "req_test" };
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
  };
  return { fetchImpl, getRequest: () => requestBody, getCalls: () => calls };
}

test("provider selection defaults to OpenAI and validates provider-specific settings", () => {
  assert.equal(getLlmConfiguration({ OPENAI_API_KEY: "key", LLM_MODEL: "gpt-test" }).provider, "openai");
  assert.throws(() => getLlmConfiguration({ LLM_PROVIDER: "other" }), /LLM_PROVIDER/);
  assert.throws(() => getLlmConfiguration({ LLM_PROVIDER: "anthropic" }), /ANTHROPIC_API_KEY/);
  const config = getLlmConfiguration({ LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "secret" });
  assert.equal(config.provider, "anthropic");
  assert.equal(config.modelName, "claude-sonnet-5");
  assert.equal(createIcpLlmAdapter({ LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "secret" })?.providerName, "anthropic");
  assert.equal(createCompanyFitLlmAdapter({ LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "secret" })?.providerName, "anthropic");
  assert.equal(createTitleFitLlmAdapter({ LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "secret" })?.providerName, "anthropic");
  assert.equal(createOpenAiIcpAdapter({ OPENAI_API_KEY: "key", LLM_MODEL: "gpt-test" })?.providerName, "openai");
});

test("Anthropic ICP adapter sends structured format and returns validated JSON", async () => {
  const mock = anthropicFetch(validIcp);
  let usage: { input_tokens: number; output_tokens: number } | undefined;
  const adapter = createAnthropicIcpAdapter({ ANTHROPIC_API_KEY: "test-key", ANTHROPIC_MODEL: "claude-test" }, mock.fetchImpl, (value) => { usage = value; })!;
  const response = await adapter.extract({ pages: [{ pageNumber: 1, text: "Segment A" }] });
  assert.equal(response.segments[0]?.name, "Segment A");
  assert.equal(adapter.providerName, "anthropic");
  assert.equal(adapter.modelName, "claude-test");
  const body = mock.getRequest()!;
  assert.equal(body.model, "claude-test");
  assert.equal(body.max_tokens, 8000);
  assert.equal((body.output_config as { format?: { type?: string } }).format?.type, "json_schema");
  const sentSchema = (body.output_config as { format: { schema: Record<string, unknown> } }).format.schema;
  assert.equal(((sentSchema.$defs as Record<string, Record<string, unknown>>).__schema0.properties as Record<string, Record<string, unknown>>).evidence.type, "string");
  assert.deepEqual(usage, { input_tokens: 10, output_tokens: 10 });
});

test("Anthropic ICP converts empty evidence to null before original Zod validation", async () => {
  const responseWithEmptyEvidence = changeEvidence(validIcp, "");
  const mock = anthropicFetch(responseWithEmptyEvidence);
  const adapter = createAnthropicIcpAdapter({ ANTHROPIC_API_KEY: "test-key" }, mock.fetchImpl)!;
  const result = await adapter.extract({ pages: [] });
  assert.deepEqual(result, validIcp);
  assert.deepEqual(extractedIcpSchema.parse(normalizeAnthropicIcpResponse(responseWithEmptyEvidence)), validIcp);
});

test("ICP evidence verification still rejects fabricated explicit evidence", () => {
  const fabricated = structuredClone(validIcp);
  fabricated.segments[0]!.industries.push({ text: "Healthcare", status: "explicit", evidence: "Fabricated phrase", pageReferences: [1], confidence: 1 });
  const verified = verifyIcpEvidence(extractedIcpSchema.parse(fabricated), [{ pageNumber: 1, text: "The document says finance." }]);
  assert.deepEqual(verified.segments[0]!.industries[0], {
    text: "Healthcare", status: "ambiguous", evidence: null, pageReferences: [], confidence: 0,
  });
});

test("Anthropic company and title adapters Zod-validate and evidence-check responses", async () => {
  const companyMock = anthropicFetch(companyResult);
  const companyAdapter = createAnthropicCompanyFitAdapter({ ANTHROPIC_API_KEY: "test-key" }, companyMock.fetchImpl)!;
  const company = await companyAdapter.evaluateCompany({ prompt: "prompt", icp: {}, company: { "Company Industry": "Consulting" } });
  assert.equal(validateCompanyFitResponse(company, { "Company Industry": "Consulting" }).status, "fit");
  const unsupported = { ...companyResult, evidence: [{ field: "Company Industry", value: "Healthcare", relevance: "Matches target." }] };
  assert.equal(validateCompanyFitResponse(unsupported, { "Company Industry": "Consulting" }).status, "needs_review");

  const titleMock = anthropicFetch(titleResult);
  const titleAdapter = createAnthropicTitleFitAdapter({ ANTHROPIC_API_KEY: "test-key" }, titleMock.fetchImpl)!;
  const title = await titleAdapter.evaluateTitle({ prompt: "prompt", icp: {}, person: { Title: "Director" } });
  assert.equal(validateTitleFitResponse(title, { Title: "Director" }).decision, "fit");
  assert.equal(validateTitleFitResponse({ ...title, evidence: [{ text: "CEO", source: "Title" }] }, { Title: "Director" }).decision, "needs_review");
});

test("Anthropic rejects invalid JSON and schema-invalid structured output", async () => {
  const invalidJson = createAnthropicIcpAdapter({ ANTHROPIC_API_KEY: "test-key" }, anthropicFetch("{broken").fetchImpl)!;
  await assert.rejects(invalidJson.extract({ pages: [] }), /invalid structured JSON/);
  const invalidSchema = createAnthropicIcpAdapter({ ANTHROPIC_API_KEY: "test-key" }, anthropicFetch({ segments: [] }).fetchImpl)!;
  await assert.rejects(invalidSchema.extract({ pages: [] }));
});

test("Anthropic HTTP 400 diagnostics retain safe error type and omit sensitive provider text", async () => {
  const sensitiveProviderMessage = "Invalid schema for Acme Person alice@example.com. Bearer sk-ant-api03-very-secret-key. PDF excerpt: confidential pricing details.";
  const fetchImpl: typeof fetch = async () => new Response(JSON.stringify({
    type: "error",
    error: { type: "invalid_request_error", message: sensitiveProviderMessage },
    request_id: "req_private_id",
  }), { status: 400, headers: { "content-type": "application/json", authorization: "Bearer response-header-secret" } });
  const adapter = createAnthropicIcpAdapter({ ANTHROPIC_API_KEY: "test-key" }, fetchImpl)!;
  await assert.rejects(adapter.extract({ pages: [{ pageNumber: 1, text: "Private PDF text" }] }), (error: unknown) => {
    assert(error instanceof Error);
    const diagnostic = error as Error & { providerHttpStatus?: number; providerErrorType?: string; diagnosticMessage?: string };
    assert.equal(diagnostic.providerHttpStatus, 400);
    assert.equal(diagnostic.providerErrorType, "invalid_request_error");
    assert.match(diagnostic.diagnosticMessage ?? "", /model availability, supported parameters, and structured-output schema/);
    assert.match(diagnostic.message, /HTTP 400/);
    assert.doesNotMatch(diagnostic.message, /alice@example\.com|sk-ant|confidential pricing|Private PDF text|response-header-secret|req_private_id/);
    assert.doesNotMatch(diagnostic.diagnosticMessage ?? "", /alice@example\.com|sk-ant|confidential pricing|Private PDF text|response-header-secret|req_private_id/);
    return true;
  });
});

test("Anthropic 429 is retried by application policy only and retry-after is honored", async () => {
  let calls = 0;
  let waited = 0;
  const fetchImpl: typeof fetch = async () => {
    calls++;
    if (calls === 1) return new Response(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "limited" } }), { status: 429, headers: { "content-type": "application/json", "retry-after": "2" } });
    return new Response(JSON.stringify({ id: "msg_test", type: "message", role: "assistant", model: "claude-test", content: [{ type: "text", text: JSON.stringify(validIcp) }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const adapter = createAnthropicIcpAdapter({ ANTHROPIC_API_KEY: "test-key" }, fetchImpl)!;
  await retryTransient(() => adapter.extract({ pages: [] }), 3, async (ms) => { waited = ms; });
  assert.equal(calls, 2);
  assert.equal(waited, 2000);
});

test("OpenAI ICP adapter keeps its Chat Completions structured JSON behavior", async () => {
  const originalFetch = globalThis.fetch;
  let body: Record<string, unknown> | undefined;
  globalThis.fetch = async (_input, init) => {
    body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(validIcp) } }] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const adapter = createOpenAiIcpAdapter({ OPENAI_API_KEY: "test-key", LLM_MODEL: "gpt-test" })!;
    assert.equal((await adapter.extract({ pages: [] })).segments[0]?.name, "Segment A");
    assert.deepEqual(body?.response_format, { type: "json_object" });
    assert.equal(body?.model, "gpt-test");
  } finally { globalThis.fetch = originalFetch; }
});
