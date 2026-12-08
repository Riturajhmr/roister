import assert from "node:assert/strict";
import test from "node:test";
import { csvCell, generateQualifiedCsv, type ExportRow } from "../src/lib/csv/final-qualification.js";

test("CSV quoting escapes commas, quotes, newlines and preserves UTF-8 text", () => {
  assert.equal(csvCell('Société, "東京"\nLabs'), '"Société, ""東京""\nLabs"');
});

test("CSV cells neutralize formulas after leading spaces and control characters", () => {
  assert.equal(csvCell(" \t=HYPERLINK(\"https://bad\")"), '"\' \t=HYPERLINK(""https://bad"")"');
  assert.equal(csvCell("\n@SUM(A1:A2)"), '"\'\n@SUM(A1:A2)"');
  assert.equal(csvCell("safe-name"), '"safe-name"');
});

test("qualified CSV generation requests bounded pages and excludes nonqualified rows", async () => {
  let next = 0;
  const requests: number[] = [];
  const calls: Array<{ limit: number; after: number }> = [];
  const fetchBatch = async (afterRow: number, _afterId: string, limit: number) => {
    calls.push({ limit, after: afterRow });
    const rows: ExportRow[] = [];
    while (next < 1205 && rows.length < limit) {
      next++;
      rows.push({ id: String(next), source_row_number: next, final_status: next === 501 ? "not_qualified" : "qualified", cleaned_full_name: `Zoë ${next}`, normalized_email: `person${next}@example.com`, original_title: "Director", cleaned_company_name: "会社", normalized_company_domain: "example.com", raw_data: {} });
    }
    requests.push(rows.length);
    return rows;
  };
  const chunks: string[] = [];
  for await (const chunk of generateQualifiedCsv({ columns: ["Person Name", "Email", "Status"], locationKey: null, linkedinKey: null }, fetchBatch, 500)) chunks.push(chunk);
  const output = chunks.join("");
  assert.equal(calls.length, 3);
  assert.ok(calls.every((call) => call.limit === 500));
  assert.equal(requests.reduce((sum, value) => sum + value, 0), 1205);
  assert.ok(output.includes("Zoë"));
  assert.ok(output.includes("会社"));
  assert.equal(output.includes("501"), false);
  assert.equal(output.split("\r\n").filter(Boolean).length, 1205);
});
