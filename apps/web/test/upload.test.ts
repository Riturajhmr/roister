import assert from "node:assert/strict";
import { test } from "node:test";
import { persistCampaignUpload, UploadServiceError } from "../src/lib/upload/service.ts";
import { validateUpload, type UploadFileLike, type UploadRole } from "../src/lib/upload/validation.ts";

const limits = { maxCsvBytes: 100, maxPdfBytes: 80 };
function fakeFile(name: string, type: string, bytes = "content"): UploadFileLike {
  return { name, type, size: Buffer.byteLength(bytes), async arrayBuffer() { return Uint8Array.from(Buffer.from(bytes)).buffer; } };
}
function dependencies(overrides: Record<string, unknown> = {}) {
  const calls: { put: string[]; deleted: string[]; saved: Array<Record<string, unknown>> } = { put: [], deleted: [], saved: [] };
  return {
    calls,
    deps: {
      limits,
      async hasCampaign() { return true; },
      async listFiles() { return []; },
      async put(key: string) { calls.put.push(key); },
      async delete(key: string) { calls.deleted.push(key); },
      async save(input: Record<string, unknown>) { calls.saved.push(input); return input; },
      ...overrides,
    },
  };
}

for (const [role, file] of [["leads_csv", fakeFile("leads.csv", "text/csv")], ["icp_pdf", fakeFile("icp.pdf", "application/pdf")]] as const) {
  test(`valid ${role} uploads store metadata`, async () => {
    const { calls, deps } = dependencies();
    const saved = await persistCampaignUpload("campaign-uuid", role as UploadRole, file, deps as never) as Record<string, unknown>;
    assert.equal(saved.fileType, role === "leads_csv" ? "csv" : "icp_pdf");
    assert.equal(calls.put.length, 1);
    assert.equal(calls.saved.length, 1);
    assert.match(String(calls.saved[0]?.objectKey), /^campaigns\/campaign-uuid\//);
    assert.doesNotMatch(String(calls.saved[0]?.objectKey), /leads\.csv|icp\.pdf/);
  });
}

test("rejects invalid MIME or extension", () => {
  assert.equal(validateUpload("leads_csv", fakeFile("leads.pdf", "text/csv"), limits)?.status, 415);
  assert.equal(validateUpload("icp_pdf", fakeFile("icp.pdf", "text/plain"), limits)?.status, 415);
});

test("rejects oversized and empty files", () => {
  assert.equal(validateUpload("leads_csv", fakeFile("leads.csv", "text/csv", "x".repeat(101)), limits)?.status, 413);
  assert.equal(validateUpload("icp_pdf", fakeFile("icp.pdf", "application/pdf", ""), limits)?.status, 400);
});

test("rejects nonexistent campaigns before storage", async () => {
  const { calls, deps } = dependencies({ async hasCampaign() { return false; } });
  await assert.rejects(() => persistCampaignUpload("missing", "leads_csv", fakeFile("leads.csv", "text/csv"), deps as never), (error: unknown) => error instanceof UploadServiceError && error.status === 404);
  assert.equal(calls.put.length, 0);
});

test("rejects duplicate file roles", async () => {
  const { calls, deps } = dependencies({ async listFiles() { return [{ fileType: "csv", uploadStatus: "uploaded" }]; } });
  await assert.rejects(() => persistCampaignUpload("campaign", "leads_csv", fakeFile("leads.csv", "text/csv"), deps as never), (error: unknown) => error instanceof UploadServiceError && error.status === 409);
  assert.equal(calls.put.length, 0);
});

test("cleans the object after a database failure", async () => {
  const { calls, deps } = dependencies({ async save() { throw new Error("database unavailable"); } });
  await assert.rejects(() => persistCampaignUpload("campaign", "leads_csv", fakeFile("leads.csv", "text/csv"), deps as never));
  assert.equal(calls.put.length, 1);
  assert.deepEqual(calls.deleted, calls.put);
});

test("attempts cleanup after a storage failure", async () => {
  const { calls, deps } = dependencies({ async put(key: string) { calls.put.push(key); throw new Error("storage unavailable"); } });
  await assert.rejects(() => persistCampaignUpload("campaign", "leads_csv", fakeFile("leads.csv", "text/csv"), deps as never));
  assert.deepEqual(calls.deleted, calls.put);
  assert.equal(calls.saved.length, 0);
});
