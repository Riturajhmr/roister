import assert from "node:assert/strict";
import { test } from "node:test";
import { createJobPoller } from "../src/job-poller.js";

test("graceful stop waits for an active job and closes the database pool once", async () => {
  let claimed = false;
  let started!: () => void;
  let release!: () => void;
  let closed = 0;
  const began = new Promise<void>((resolve) => { started = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const poller = createJobPoller({
    workerId: "test-worker", pollIntervalMs: 1,
    async claim() { if (claimed) return null; claimed = true; return { id: "job", campaign_id: "campaign", idempotency_key: "csv-import:file" }; },
    async process() { started(); await gate; },
    async fail() { throw new Error("not expected"); },
    async close() { closed += 1; },
  });
  const run = poller.start();
  await began;
  let stopped = false;
  const stopping = poller.stop().then(() => { stopped = true; });
  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(stopped, false);
  release();
  await stopping;
  await run;
  assert.equal(closed, 1);
});
