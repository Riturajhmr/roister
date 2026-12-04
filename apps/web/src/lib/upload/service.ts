import { createHash, randomUUID } from "node:crypto";
import type { CampaignFile, NewCampaignFile } from "@roister/database";
import type { UploadFileLike, UploadRole } from "./validation";
import { validateUpload } from "./validation";

export class UploadServiceError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export interface UploadDependencies {
  hasCampaign(campaignId: string): Promise<boolean>;
  listFiles(campaignId: string): Promise<Array<{ fileType: "csv" | "icp_pdf"; uploadStatus: string }>>;
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  save(input: NewCampaignFile): Promise<CampaignFile>;
  limits: { maxCsvBytes: number; maxPdfBytes: number };
}

export async function persistCampaignUpload(campaignId: string, role: UploadRole, file: UploadFileLike, dependencies: UploadDependencies): Promise<CampaignFile> {
  if (!await dependencies.hasCampaign(campaignId)) throw new UploadServiceError(404, "Campaign not found.");
  const validation = validateUpload(role, file, dependencies.limits);
  if (validation) throw new UploadServiceError(validation.status, validation.message);
  const fileType = role === "leads_csv" ? "csv" : "icp_pdf";
  const existing = await dependencies.listFiles(campaignId);
  if (existing.some((item) => item.fileType === fileType && item.uploadStatus !== "failed")) throw new UploadServiceError(409, "A file for this role is already attached to the campaign.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const objectKey = `campaigns/${campaignId}/${role}/${randomUUID()}`;
  const checksum = createHash("sha256").update(bytes).digest("hex");
  try {
    await dependencies.put(objectKey, bytes, file.type);
    return await dependencies.save({ campaignId, fileType, originalFilename: file.name.trim(), storageProvider: "s3-compatible", objectKey, contentType: file.type, fileSize: file.size, checksum, uploadStatus: "uploaded" });
  } catch (error) {
    try { await dependencies.delete(objectKey); } catch { /* best effort compensation */ }
    throw error;
  }
}
