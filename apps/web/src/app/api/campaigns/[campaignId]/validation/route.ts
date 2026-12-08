import { DeterministicValidationQueueError, enqueueDeterministicValidation, getCampaign, getDeterministicValidationMetrics } from "@roister/database";
import { apiFailure, jsonError } from "@/lib/api/http";
import { campaignIdSchema } from "@/lib/campaigns/service";

export async function GET(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const result = await getDeterministicValidationMetrics(campaignId);
    const { job, counters } = result;
    return Response.json({ data: { job: job ? { id: job.id, status: job.status, stage: job.current_stage, totalRows: job.total_rows, processedRows: job.processed_rows, currentBatch: job.current_batch, retryCount: job.retry_count, completedAt: job.completed_at, lastError: job.last_error } : null, counters } });
  } catch (error) { return apiFailure(error); }
}

export async function POST(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const result = await enqueueDeterministicValidation(campaignId);
    return Response.json({ data: { id: result.job?.id, status: result.job?.status, eligible: result.eligible, titleFitJobId: result.titleJobId } }, { status: 202 });
  } catch (error) {
    if (error instanceof DeterministicValidationQueueError) return jsonError(error.message, ["already_running", "already_completed"].includes(error.code) ? 409 : 400);
    return apiFailure(error);
  }
}
