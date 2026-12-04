import assert from "node:assert/strict";
import test from "node:test";
import { activatePromptVersion, icpExtractionIdempotencyKey, icpPromptGenerationKey, savePromptVersion } from "../src/icp.js";

type StoredPrompt = { id: string; campaign_id: string; fit_stage: string; version_number: number; prompt_text: string; is_active: boolean };
function fakePool() {
  const prompts: StoredPrompt[] = [];
  let sequence = 0;
  return {
    prompts,
    async connect() {
      return {
        async query(sql: string, values: unknown[] = []) {
          const query = sql.replace(/\s+/g, " ").trim();
          if (["BEGIN", "COMMIT", "ROLLBACK"].includes(query)) return { rows: [], rowCount: 0 };
          if (query.startsWith("SELECT id FROM campaigns")) return { rows: [{ id: values[0] }], rowCount: 1 };
          if (query.startsWith("SELECT COALESCE(MAX(version_number)")) {
            const list = prompts.filter((item) => item.campaign_id === values[0] && item.fit_stage === values[1]);
            return { rows: [{ max: list.reduce((max, item) => Math.max(max, item.version_number), 0) }], rowCount: 1 };
          }
          if (query.startsWith("UPDATE prompt_versions SET is_active = false")) {
            for (const prompt of prompts) if (prompt.campaign_id === values[0] && prompt.fit_stage === values[1]) prompt.is_active = false;
            return { rows: [], rowCount: 1 };
          }
          if (query.startsWith("INSERT INTO prompt_versions")) {
            const prompt: StoredPrompt = { id: `prompt-${++sequence}`, campaign_id: String(values[0]), fit_stage: String(values[1]), version_number: Number(values[2]), prompt_text: String(values[3]), is_active: true };
            prompts.push(prompt); return { rows: [prompt], rowCount: 1 };
          }
          if (query.startsWith("SELECT fit_stage FROM prompt_versions")) {
            const prompt = prompts.find((item) => item.id === values[0] && item.campaign_id === values[1]);
            return { rows: prompt ? [{ fit_stage: prompt.fit_stage }] : [], rowCount: prompt ? 1 : 0 };
          }
          if (query.startsWith("UPDATE prompt_versions SET is_active = true")) {
            const prompt = prompts.find((item) => item.id === values[0] && item.campaign_id === values[1]);
            if (prompt) prompt.is_active = true;
            return { rows: prompt ? [prompt] : [], rowCount: prompt ? 1 : 0 };
          }
          throw new Error(`Unexpected test SQL: ${query}`);
        },
        release() {},
      };
    },
  };
}

test("prompt edits create history, stages sequence independently, and activation switches the active version", async () => {
  const pool = fakePool();
  const company1 = await savePromptVersion({ campaignId: "campaign", fitStage: "company_fit", promptText: "Company v1", sourceIcpProfileId: null }, pool as never) as StoredPrompt;
  const title1 = await savePromptVersion({ campaignId: "campaign", fitStage: "title_fit", promptText: "Title v1", sourceIcpProfileId: null }, pool as never) as StoredPrompt;
  const company2 = await savePromptVersion({ campaignId: "campaign", fitStage: "company_fit", promptText: "Company v2", sourceIcpProfileId: null }, pool as never) as StoredPrompt;
  assert.equal(company1.version_number, 1);
  assert.equal(title1.version_number, 1);
  assert.equal(company2.version_number, 2);
  assert.equal(pool.prompts.length, 3);
  assert.deepEqual(pool.prompts.filter((item) => item.fit_stage === "company_fit" && item.is_active).map((item) => item.id), [company2.id]);
  await activatePromptVersion("campaign", company1.id, pool as never);
  assert.deepEqual(pool.prompts.filter((item) => item.fit_stage === "company_fit" && item.is_active).map((item) => item.id), [company1.id]);
  assert.deepEqual(pool.prompts.filter((item) => item.fit_stage === "title_fit" && item.is_active).map((item) => item.id), [title1.id]);
});

test("ICP processing retries reuse stable source and stage idempotency keys", () => {
  const source = "file-uuid";
  assert.equal(icpExtractionIdempotencyKey(source), icpExtractionIdempotencyKey(source));
  assert.equal(icpPromptGenerationKey(source, "company_fit"), icpPromptGenerationKey(source, "company_fit"));
  assert.notEqual(icpPromptGenerationKey(source, "company_fit"), icpPromptGenerationKey(source, "title_fit"));
});
