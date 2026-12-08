import { getCampaign, listCampaignFiles, saveCampaignFile } from "@roister/database";
import { z } from "zod";
import { apiFailure, jsonError, publicCampaignFile } from "@/lib/api/http";
import { createS3Storage } from "@/lib/storage/adapter";
import { getStorageConfig } from "@/lib/storage/config";
import { withStorageClient } from "@/lib/storage/with-storage-client";
import { persistCampaignUpload, UploadServiceError } from "@/lib/upload/service";
import { campaignIdSchema } from "@/lib/campaigns/service";

const roleSchema = z.enum(["leads_csv", "icp_pdf"]);

export async function GET(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    return Response.json({ data: (await listCampaignFiles(campaignId)).map(publicCampaignFile) });
  } catch (error) { return apiFailure(error); }
}

export async function POST(request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    const config = getStorageConfig();
    const lengthHeader = request.headers.get("content-length");
    if (!lengthHeader || !/^\d+$/.test(lengthHeader)) return jsonError("Content-Length is required for bounded file uploads.", 411);
    if (Number(lengthHeader) > Math.max(config.maxCsvBytes, config.maxPdfBytes) + 1024 * 1024) return jsonError("Upload request exceeds the configured file size limit.", 413);
    let form: FormData;
    try { form = await request.formData(); } catch { return jsonError("Request body must be valid multipart form data.", 400); }
    const roleResult = roleSchema.safeParse(form.get("role"));
    const file = form.get("file");
    if (!roleResult.success || !(file instanceof File)) return jsonError("Provide a file and a valid role (leads_csv or icp_pdf).", 400);
    const role = roleResult.data;
    return await withStorageClient(createS3Storage(config), async (storage) => {
      const saved = await persistCampaignUpload(campaignId, role, file, {
        hasCampaign: async (id) => Boolean(await getCampaign(id)),
        listFiles: listCampaignFiles,
        put: storage.put,
        delete: storage.delete,
        save: saveCampaignFile,
        limits: { maxCsvBytes: config.maxCsvBytes, maxPdfBytes: config.maxPdfBytes },
      });
      return Response.json({ data: publicCampaignFile(saved) }, { status: 201 });
    });
  } catch (error) { return error instanceof UploadServiceError ? jsonError(error.message, error.status) : apiFailure(error); }
}
