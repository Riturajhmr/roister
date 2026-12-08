import { getCampaign, getFinalQualificationMetrics, getQualifiedExportBatch, getQualifiedExportFields } from "@roister/database";
import { generateQualifiedCsv } from "@/lib/csv/final-qualification";
import { apiFailure, jsonError } from "@/lib/api/http";
import { campaignIdSchema } from "@/lib/campaigns/service";

export const runtime = "nodejs";
export async function GET(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    const campaign = await getCampaign(campaignId);
    if (!campaign) return jsonError("Campaign not found.", 404);
    const metrics = await getFinalQualificationMetrics(campaignId);
    if (!metrics.job || metrics.job.status !== "completed" || !metrics.isCurrent) return jsonError("Current final qualification must complete before export.", 409);
    if (!metrics.counters.qualified) return jsonError("There are no currently qualified leads to export.", 404);
    const fields = await getQualifiedExportFields(campaignId, metrics.job.id);
    const csv = generateQualifiedCsv({ ...fields, locationKey: fields.locationKey ?? null, linkedinKey: fields.linkedinKey ?? null }, (afterRow, afterLeadId, limit) => getQualifiedExportBatch({ campaignId, jobId: metrics.job!.id, locationKey: fields.locationKey ?? null, linkedinKey: fields.linkedinKey ?? null, afterRow, afterLeadId, limit }));
    const encoder = new TextEncoder();
    const iterator = csv[Symbol.asyncIterator]();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) { controller.enqueue(encoder.encode("\uFEFF")); },
      async pull(controller) {
        try {
          const next = await iterator.next();
          if (next.done) controller.close(); else controller.enqueue(encoder.encode(next.value));
        } catch (error) { controller.error(error); }
      },
      async cancel() { await iterator.return?.(undefined); },
    });
    const slug = campaign.name.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-|-$/gu, "").slice(0, 60) || "campaign";
    return new Response(stream, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="roister-${slug}-qualified-leads.csv"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return apiFailure(error); }
}
