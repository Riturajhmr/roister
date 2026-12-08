import { getCampaign, getLeadCompanyFitResult } from "@roister/database";
import { apiFailure, jsonError } from "@/lib/api/http";
import { campaignIdSchema } from "@/lib/campaigns/service";

const uuidSchema = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export async function GET(_request: Request, context: { params: Promise<{ campaignId: string; leadId: string }> }) {
  const { campaignId, leadId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success || !uuidSchema.test(leadId)) return jsonError("Campaign and lead IDs must be valid UUIDs.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const result = await getLeadCompanyFitResult(campaignId, leadId);
    return result ? Response.json({ data: result }) : jsonError("Company-fit result not found for this lead.", 404);
  } catch (error) { return apiFailure(error); }
}
