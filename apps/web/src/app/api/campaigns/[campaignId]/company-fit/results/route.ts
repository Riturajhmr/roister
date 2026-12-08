import { getCampaign, listCompanyFitResults } from "@roister/database";
import { z } from "zod";
import { apiFailure, jsonError } from "@/lib/api/http";
import { campaignIdSchema } from "@/lib/campaigns/service";

const querySchema = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).max(1_000_000).default(0) });
export async function GET(request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return jsonError("Invalid result pagination.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const result = await listCompanyFitResults(campaignId, query.data.limit, query.data.offset);
    return Response.json({ data: result });
  } catch (error) { return apiFailure(error); }
}
