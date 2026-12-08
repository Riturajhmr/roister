import { getCampaign, listFinalQualificationResults } from "@roister/database";
import { z } from "zod";
import { apiFailure, jsonError } from "@/lib/api/http";
import { campaignIdSchema } from "@/lib/campaigns/service";

const querySchema = z.object({ limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).max(1_000_000).default(0), status: z.enum(["all", "qualified", "not_qualified", "needs_review"]).default("all"), search: z.string().trim().max(120).default(""), sort: z.enum(["sourceRow", "name"]).default("sourceRow") });
export async function GET(request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!query.success) return jsonError("Invalid final qualification result filters or pagination.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    return Response.json({ data: await listFinalQualificationResults({ campaignId, ...query.data }) });
  } catch (error) { return apiFailure(error); }
}
