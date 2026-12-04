import { ZodError } from "zod";

export function jsonError(message: string, status: number) {
  return Response.json({ error: { message } }, { status });
}

export function publicCampaignFile(file: {
  id: string; campaignId: string; fileType: string; originalFilename: string; contentType: string | null;
  fileSize: number; checksum: string | null; uploadStatus: string; createdAt: Date;
}) {
  return { id: file.id, campaignId: file.campaignId, fileType: file.fileType, originalFilename: file.originalFilename, contentType: file.contentType, fileSize: file.fileSize, checksum: file.checksum, uploadStatus: file.uploadStatus, createdAt: file.createdAt };
}

export function apiFailure(error: unknown) {
  if (error instanceof ZodError) return jsonError("Request validation failed.", 400);
  if (error instanceof Error && error.message.includes("not configured")) return jsonError("Database or object storage is not configured. Set the required server environment variables.", 503);
  return jsonError("The request could not be completed. Please try again.", 500);
}
