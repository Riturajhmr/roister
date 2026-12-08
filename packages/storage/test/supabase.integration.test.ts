import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { createS3Storage, getStorageConfig } from "../src/index.ts";

const requiredEnvironment = [
  "OBJECT_STORAGE_ENDPOINT",
  "OBJECT_STORAGE_REGION",
  "OBJECT_STORAGE_ACCESS_KEY_ID",
  "OBJECT_STORAGE_SECRET_ACCESS_KEY",
  "OBJECT_STORAGE_BUCKET",
];
const configured = requiredEnvironment.every((key) => Boolean(process.env[key]?.trim()));

function isMissingObject(error: unknown) {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { name?: unknown; Code?: unknown; code?: unknown; $metadata?: { httpStatusCode?: unknown } };
  return candidate.$metadata?.httpStatusCode === 404 || [candidate.name, candidate.Code, candidate.code].some((value) => value === "NotFound" || value === "NoSuchKey");
}

test("Supabase private bucket supports upload, stream download, and deletion", { skip: !configured && "Storage environment is not fully configured." }, async (context) => {
  const storage = createS3Storage(getStorageConfig());
  const key = `integration-tests/supabase-storage/${Date.now()}-${randomUUID()}.txt`;
  const contents = `Roister Supabase Storage integration test ${randomUUID()}\n`;
  let cleanupConfirmed = false;

  const confirmMissing = async () => {
    try {
      const stream = await storage.getStream(key);
      stream.destroy();
      throw new Error("Temporary object was still present after deletion.");
    } catch (error) {
      if (!isMissingObject(error)) throw new Error("Could not confirm the temporary object was deleted.");
    }
  };

  try {
    try {
      await storage.put(key, Buffer.from(contents, "utf8"), "text/plain; charset=utf-8");
    } catch {
      throw new Error("Supabase integration upload failed.");
    }
    context.diagnostic("Upload result: succeeded");

    let downloaded: string;
    try {
      const stream = await storage.getStream(key);
      const chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      downloaded = Buffer.concat(chunks).toString("utf8");
    } catch {
      throw new Error("Supabase integration download failed.");
    }
    assert.equal(downloaded, contents, "Downloaded object content must exactly match the uploaded text.");
    context.diagnostic("Download/content verification result: succeeded");

    try {
      await storage.delete(key);
    } catch {
      throw new Error("Supabase integration delete failed.");
    }
    context.diagnostic("Delete result: succeeded");

    await confirmMissing();
    cleanupConfirmed = true;
    context.diagnostic("Final cleanup result: object absence confirmed");
  } finally {
    if (!cleanupConfirmed) {
      try {
        await storage.delete(key);
        await confirmMissing();
        context.diagnostic("Final cleanup result: object absence confirmed after retry");
      } catch {
        context.diagnostic("Final cleanup result: could not be confirmed");
      }
    }
    storage.close();
  }
});
