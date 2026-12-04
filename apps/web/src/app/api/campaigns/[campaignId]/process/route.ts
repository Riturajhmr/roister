import { enqueueCsvImport, getCampaign, listCampaignFiles } from "@roister/database";
import { apiFailure, jsonError } from "@/lib/api/http";
import { campaignIdSchema } from "@/lib/campaigns/service";

export async function POST(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const csv = (await listCampaignFiles(campaignId)).find((file) => file.fileType === "csv" && file.uploadStatus === "uploaded");
    if (!csv) return jsonError("Upload a leads CSV before starting import.", 400);
    const job = await enqueueCsvImport(campaignId, csv.id);
    return Response.json({ data: { id: job?.id, status: job?.status, stage: job?.currentStage } }, { status: 202 });
  } catch (error) { return apiFailure(error); }
}
