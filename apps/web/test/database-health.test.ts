import assert from "node:assert/strict";
import { test } from "node:test";
import { databaseHealthResponse } from "../src/lib/health/database.ts";

test("database health returns 200 when the SELECT 1 health check succeeds", async () => {
  const response = await databaseHealthResponse(async () => ({ configured: true, healthy: true }));

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok", database: "reachable" });
});

test("database health returns sanitized 503 when the database is unconfigured or unreachable", async () => {
  const unconfigured = await databaseHealthResponse(async () => ({ configured: false, healthy: false }));
  assert.equal(unconfigured.status, 503);
  assert.deepEqual(await unconfigured.json(), { status: "error", database: "unavailable" });

  const unreachable = await databaseHealthResponse(async () => {
    throw new Error("connection failed: postgres://user:secret@example.invalid/database");
  });
  assert.equal(unreachable.status, 503);
  const body = await unreachable.text();
  assert.equal(body, '{"status":"error","database":"unavailable"}');
  assert.doesNotMatch(body, /secret|postgres:|example\.invalid/);
});
