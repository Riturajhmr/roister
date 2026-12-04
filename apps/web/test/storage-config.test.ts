import assert from "node:assert/strict";
import { test } from "node:test";
import { getStorageConfig } from "../src/lib/storage/config.ts";

const configured = {
  OBJECT_STORAGE_ENDPOINT: "https://account.r2.example",
  OBJECT_STORAGE_BUCKET: "private-leads",
  OBJECT_STORAGE_ACCESS_KEY_ID: "test-access-key",
  OBJECT_STORAGE_SECRET_ACCESS_KEY: "test-secret",
};

test("validates storage config and applies documented size defaults", () => {
  const config = getStorageConfig(configured);
  assert.equal(config.maxCsvBytes, 50 * 1024 * 1024);
  assert.equal(config.maxPdfBytes, 20 * 1024 * 1024);
  assert.equal(config.region, "auto");
});

test("reports missing credentials and invalid limits or endpoint", () => {
  assert.throws(() => getStorageConfig({}), /not configured/);
  assert.throws(() => getStorageConfig({ ...configured, OBJECT_STORAGE_ENDPOINT: "file:///tmp" }), /HTTP or HTTPS/);
  assert.throws(() => getStorageConfig({ ...configured, MAX_CSV_FILE_SIZE_BYTES: "0" }), /positive integer/);
});
