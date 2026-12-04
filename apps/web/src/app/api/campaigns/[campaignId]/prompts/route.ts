import { getCampaign, getCampaignIcp, getCampaignPrompts, savePromptVersion } from "@roister/database";
import { z } from "zod";
import { apiFailure, jsonError } from "@/lib/api/http";
import { campaignIdSchema } from "@/lib/campaigns/service";

export async function GET(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const prompts = await getCampaignPrompts(campaignId);
    return Response.json({ data: prompts.map(({ id, campaignId: promptCampaignId, fitStage, versionNumber, promptText, sourceIcpProfileId, isActive, providerName, modelName, createdAt }) => ({ id, campaignId: promptCampaignId, fitStage, versionNumber, promptText, sourceIcpProfileId, isActive, providerName, modelName, createdAt })) });
  } catch (error) { return apiFailure(error); }
}

const editSchema = z.object({ fitStage: z.enum(["company_fit", "title_fit"]), promptText: z.string().trim().min(1).max(100_000) });
export async function POST(request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  let body: unknown;
  try { body = await request.json(); } catch { return jsonError("Request body must be valid JSON.", 400); }
  const parsed = editSchema.safeParse(body);
  if (!parsed.success) return jsonError("Provide a valid prompt stage and non-empty prompt text.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const icp = await getCampaignIcp(campaignId);
    const prompt = await savePromptVersion({ campaignId, ...parsed.data, sourceIcpProfileId: icp?.id ?? null });
    return Response.json({ data: prompt }, { status: 201 });
  } catch (error) { return apiFailure(error); }
}
