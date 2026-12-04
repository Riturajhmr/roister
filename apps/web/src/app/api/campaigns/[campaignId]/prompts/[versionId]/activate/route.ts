import { activatePromptVersion, getCampaign } from "@roister/database";
import { apiFailure, jsonError } from "@/lib/api/http";
import { campaignIdSchema } from "@/lib/campaigns/service";

export async function POST(_request: Request, context: { params: Promise<{ campaignId: string; versionId: string }> }) {
  const { campaignId, versionId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(versionId)) return jsonError("Campaign and prompt version IDs must be valid UUIDs.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const prompt = await activatePromptVersion(campaignId, versionId);
    if (!prompt) return jsonError("Prompt version not found for this campaign.", 404);
    return Response.json({ data: prompt });
  } catch (error) { return apiFailure(error); }
}
