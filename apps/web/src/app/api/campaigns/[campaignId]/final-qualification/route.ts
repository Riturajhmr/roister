import { FinalQualificationQueueError, enqueueFinalQualification, getCampaign, getFinalQualificationMetrics } from "@roister/database";
import { apiFailure, jsonError } from "@/lib/api/http";
import { campaignIdSchema } from "@/lib/campaigns/service";

export async function GET(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const result = await getFinalQualificationMetrics(campaignId);
    const job = result.job;
    return Response.json({ data: { job: job ? { id: job.id, status: job.status, totalRows: job.total_rows, processedRows: job.processed_rows, currentBatch: job.current_batch, retryCount: job.retry_count, completedAt: job.completed_at, lastError: job.last_error } : null, isCurrent: result.isCurrent, prerequisitesComplete: result.prerequisitesComplete, counters: result.counters } });
  } catch (error) { return apiFailure(error); }
}

export async function POST(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const result = await enqueueFinalQualification(campaignId);
    return Response.json({ data: { id: (result.job as { id: string }).id, status: (result.job as { status: string }).status, eligible: result.total } }, { status: 202 });
  } catch (error) {
    if (error instanceof FinalQualificationQueueError) return jsonError(error.message, ["already_running", "already_completed"].includes(error.code) ? 409 : 400);
    return apiFailure(error);
  }
}
