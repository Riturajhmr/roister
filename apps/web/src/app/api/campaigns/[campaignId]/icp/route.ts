import { enqueueIcpExtraction, getCampaign, getCampaignIcp, getCampaignIcpJob } from "@roister/database";
import { z } from "zod";
import { apiFailure, jsonError } from "@/lib/api/http";
import { campaignIdSchema } from "@/lib/campaigns/service";

export async function GET(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const [profile, job] = await Promise.all([getCampaignIcp(campaignId), getCampaignIcpJob(campaignId)]);
    return Response.json({ data: { profile: profile ? { id: profile.id, extractionStatus: profile.extractionStatus, extractionError: profile.extractionError, criteria: profile.extractedCriteria, metadata: profile.extractionMetadata, providerName: profile.providerName, modelName: profile.modelName, createdAt: profile.createdAt } : null, job } });
  } catch (error) { return apiFailure(error); }
}

const requestSchema = z.object({ sourceFileId: z.string().uuid() });
export async function POST(request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  let body: unknown;
  try { body = await request.json(); } catch { return jsonError("Request body must be valid JSON.", 400); }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return jsonError("Provide a valid uploaded ICP file ID.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const job = await enqueueIcpExtraction(campaignId, parsed.data.sourceFileId);
    return Response.json({ data: { id: job?.id, status: job?.status, stage: job?.currentStage } }, { status: 202 });
  } catch (error) { return apiFailure(error); }
}
