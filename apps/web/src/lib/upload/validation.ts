export type UploadRole = "leads_csv" | "icp_pdf";
export type UploadFileLike = { name: string; type: string; size: number; arrayBuffer(): Promise<ArrayBuffer> };

const csvMimes = new Set(["text/csv", "application/csv", "application/vnd.ms-excel"]);

export function validateUpload(role: UploadRole, file: Pick<UploadFileLike, "name" | "type" | "size">, limits: { maxCsvBytes: number; maxPdfBytes: number }) {
  const extension = file.name.trim().split(".").pop()?.toLowerCase();
  const accepted = role === "leads_csv" ? extension === "csv" && csvMimes.has(file.type) : extension === "pdf" && file.type === "application/pdf";
  if (!accepted) return { status: 415, message: "File extension and MIME type do not match the selected file role." };
  const maxBytes = role === "leads_csv" ? limits.maxCsvBytes : limits.maxPdfBytes;
  if (file.size > maxBytes) return { status: 413, message: `File exceeds the ${role === "leads_csv" ? "CSV" : "PDF"} size limit.` };
  if (file.size === 0) return { status: 400, message: "Empty files cannot be uploaded." };
  return null;
}
