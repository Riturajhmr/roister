export type ExportRow = {
  source_row_number: number;
  id: string;
  final_status: "qualified" | "not_qualified" | "needs_review";
  cleaned_full_name: string | null;
  normalized_email: string | null;
  original_title: string | null;
  cleaned_company_name: string | null;
  normalized_company_domain: string | null;
  raw_data: Record<string, unknown>;
};
export type ExportFieldSet = { columns: string[]; locationKey: string | null; linkedinKey: string | null };

export function csvCell(value: unknown): string {
  let text = value == null ? "" : String(value);
  const significant = text.replace(/^[\s\u0000-\u001f\u007f]+/u, "");
  if (/^[=+\-@]/u.test(significant)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function exportRowValues(row: ExportRow, fields: ExportFieldSet): unknown[] {
  return [row.cleaned_full_name, row.normalized_email, row.original_title, row.cleaned_company_name, row.normalized_company_domain,
    ...(fields.locationKey ? [row.raw_data[fields.locationKey]] : []),
    ...(fields.linkedinKey ? [row.raw_data[fields.linkedinKey]] : []), "qualified"];
}

export async function* generateQualifiedCsv(fields: ExportFieldSet, fetchBatch: (afterRow: number, afterLeadId: string, limit: number) => Promise<ExportRow[]>, batchSize = 500): AsyncGenerator<string> {
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 3000) throw new Error("CSV export batch size must be between 1 and 3000.");
  yield `${fields.columns.map(csvCell).join(",")}\r\n`;
  let afterRow = 0;
  let afterId = "";
  while (true) {
    const batch = await fetchBatch(afterRow, afterId, batchSize);
    if (!batch.length) return;
    const qualified = batch.filter((row) => row.final_status === "qualified");
    if (qualified.length) yield qualified.map((row) => exportRowValues(row, fields).map(csvCell).join(",")).join("\r\n") + "\r\n";
    const last = batch.at(-1)!;
    afterRow = last.source_row_number;
    afterId = last.id;
    if (batch.length < batchSize) return;
  }
}
