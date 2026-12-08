import { CompanyFitQueueError, enqueueCompanyFit, getCampaign, getCompanyFitMetrics } from "@roister/database";
import { apiFailure, jsonError } from "@/lib/api/http";
import { campaignIdSchema } from "@/lib/campaigns/service";

export async function GET(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const status = await getCompanyFitMetrics(campaignId);
    if (!status) return Response.json({ data: null });
    return Response.json({ data: { job: status.job ? { id: status.job.id, status: status.job.status, stage: status.job.currentStage, totalRows: status.job.totalRows, processedRows: status.job.processedRows, currentBatch: status.job.currentBatch, retryCount: status.job.retryCount, createdAt: status.job.createdAt, completedAt: status.job.completedAt, lastError: status.job.lastError } : null, counters: status.counters, errors: status.errors, isCurrent: status.isCurrent } });
  } catch (error) { return apiFailure(error); }
}

export async function POST(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const result = await enqueueCompanyFit(campaignId);
    return Response.json({ data: { id: result.job?.id, status: result.job?.status, stage: result.job?.currentStage, totalRetainedLeads: result.retainedCount, promptVersionId: result.prompt.id, icpProfileId: result.profile.id } }, { status: 202 });
  } catch (error) {
    if (error instanceof CompanyFitQueueError) {
      const status = ["already_running", "already_completed"].includes(error.code) ? 409 : 400;
      return jsonError(error.message, status);
    }
    return apiFailure(error);
  }
}
