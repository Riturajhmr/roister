import { createCampaign, listCampaigns } from "@roister/database";
import { apiFailure, jsonError } from "@/lib/api/http";
import { campaignCreateSchema, createCampaignRecord, listCampaignRecords } from "@/lib/campaigns/service";

export async function GET() {
  try {
    const items = await listCampaignRecords(listCampaigns);
    return Response.json({ data: items.map((item) => ({ ...item, leadCount: 0 })) });
  } catch (error) { return apiFailure(error); }
}

export async function POST(request: Request) {
  let body: unknown;
  try { body = await request.json(); } catch { return jsonError("Request body must be valid JSON.", 400); }
  const parsed = campaignCreateSchema.safeParse(body);
  if (!parsed.success) return jsonError("Campaign name is required and must be 120 characters or fewer.", 400);
  try {
    const campaign = await createCampaignRecord(parsed.data, (name) => createCampaign({ name }));
    return Response.json({ data: { ...campaign, leadCount: 0 } }, { status: 201 });
  } catch (error) { return apiFailure(error); }
}
