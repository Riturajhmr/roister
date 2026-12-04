import { getCampaign, listCampaignFiles } from "@roister/database";
import { apiFailure, jsonError, publicCampaignFile } from "@/lib/api/http";
import { campaignIdSchema, getCampaignRecord } from "@/lib/campaigns/service";

export async function GET(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    const campaign = await getCampaignRecord(campaignId, getCampaign);
    if (!campaign) return jsonError("Campaign not found.", 404);
    const files = await listCampaignFiles(campaignId);
    return Response.json({ data: { ...campaign, leadCount: 0, files: files.map(publicCampaignFile) } });
  } catch (error) { return apiFailure(error); }
}
