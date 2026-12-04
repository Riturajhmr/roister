import assert from "node:assert/strict";
import { test } from "node:test";
import { createCampaignRecord, getCampaignRecord, listCampaignRecords } from "../src/lib/campaigns/service.ts";

test("campaign creation validates and trims the name before repository persistence", async () => {
  let storedName = "";
  const result = await createCampaignRecord({ name: "  Spring outbound  " }, async (name) => { storedName = name; return { id: "id", name }; });
  assert.equal(storedName, "Spring outbound");
  assert.deepEqual(result, { id: "id", name: "Spring outbound" });
});

test("rejects blank or overlong campaign input", async () => {
  await assert.rejects(() => createCampaignRecord({ name: "   " }, async () => ({})));
  await assert.rejects(() => createCampaignRecord({ name: "x".repeat(121) }, async () => ({})));
  await assert.rejects(() => createCampaignRecord({ name: "ok", unexpected: true }, async () => ({})));
});

test("campaign listing returns repository newest-first order", async () => {
  const ordered = [{ id: "new" }, { id: "old" }];
  assert.deepEqual(await listCampaignRecords(async () => ordered), ordered);
});

test("campaign retrieval validates UUID and returns null when missing", async () => {
  await assert.rejects(() => getCampaignRecord("not-a-uuid", async () => null));
  assert.equal(await getCampaignRecord("00000000-0000-4000-8000-000000000001", async () => null), null);
});
