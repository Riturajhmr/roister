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

test("a title-fit claim is routed to the title-fit processor", async () => {
  let processedStage = "";
  let claimCount = 0;
  const poller = createJobPoller({
    workerId: "title-fit-worker", pollIntervalMs: 1,
    async claim() { claimCount++; if (claimCount > 1) return null; return { id: "title-job", campaign_id: "campaign", idempotency_key: "title-fit:key", current_stage: "title_fit" }; },
    async process(job) { processedStage = job.current_stage; },
    async fail() { throw new Error("not expected"); },
    async close() {},
  });
  const run = poller.start();
  while (!processedStage) await new Promise((resolve) => setTimeout(resolve, 1));
  await poller.stop();
  await run;
  assert.equal(processedStage, "title_fit");
});

test("a clean-stage claim is routed to deterministic validation", async () => {
  let processedStage = "";
  let claimCount = 0;
  const poller = createJobPoller({
    workerId: "clean-worker", pollIntervalMs: 1,
    async claim() { claimCount++; if (claimCount > 1) return null; return { id: "clean-job", campaign_id: "campaign", idempotency_key: "clean:1.0.0:title", current_stage: "clean" }; },
    async process(job) { processedStage = job.current_stage; },
    async fail() { throw new Error("not expected"); },
    async close() {},
  });
  const run = poller.start();
  while (!processedStage) await new Promise((resolve) => setTimeout(resolve, 1));
  await poller.stop();
  await run;
  assert.equal(processedStage, "clean");
});

test("a finalize-stage claim is routed to final qualification", async () => {
  let processedStage = "";
  let claimCount = 0;
  const poller = createJobPoller({
    workerId: "finalize-worker", pollIntervalMs: 1,
    async claim() { claimCount++; if (claimCount > 1) return null; return { id: "final-job", campaign_id: "campaign", idempotency_key: "finalize:1.0.0:none:none", current_stage: "finalize" }; },
    async process(job) { processedStage = job.current_stage; },
    async fail() { throw new Error("not expected"); },
    async close() {},
  });
  const run = poller.start();
  while (!processedStage) await new Promise((resolve) => setTimeout(resolve, 1));
  await poller.stop();
  await run;
  assert.equal(processedStage, "finalize");
});
