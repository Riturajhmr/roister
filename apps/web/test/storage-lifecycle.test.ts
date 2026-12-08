import assert from "node:assert/strict";
import { test } from "node:test";
import type { ObjectStorage } from "@roister/storage";
import { withStorageClient } from "../src/lib/storage/with-storage-client.ts";

function fakeStorage(events: string[]): ObjectStorage {
  return {
    async put() {},
    async delete() {},
    async getStream() { throw new Error("Not used by this test."); },
    close() { events.push("close"); },
  };
}

test("closes the S3 client after the awaited upload operation completes", async () => {
  const events: string[] = [];
  const result = await withStorageClient(fakeStorage(events), async () => {
    await Promise.resolve();
    events.push("operation-complete");
    return "saved";
  });

  assert.equal(result, "saved");
  assert.deepEqual(events, ["operation-complete", "close"]);
});

test("closes the S3 client after a failed upload operation and preserves its error", async () => {
  const events: string[] = [];
  const error = new Error("database save failed");

  await assert.rejects(
    withStorageClient(fakeStorage(events), async () => {
      await Promise.resolve();
      events.push("operation-failed");
      throw error;
    }),
    (actual) => actual === error,
  );

  assert.deepEqual(events, ["operation-failed", "close"]);
});
