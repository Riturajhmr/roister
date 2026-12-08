import { getCampaign, enqueueTitleFit, getTitleFitMetrics, TitleFitQueueError } from "@roister/database";
import { apiFailure, jsonError } from "@/lib/api/http";
import { campaignIdSchema } from "@/lib/campaigns/service";

export async function GET(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const status = await getTitleFitMetrics(campaignId);
    const job = status.job;
    return Response.json({ data: { job: job ? { id: job.id, status: job.status, stage: job.currentStage, totalRows: job.totalRows, processedRows: job.processedRows, currentBatch: job.currentBatch, retryCount: job.retryCount, createdAt: job.createdAt, completedAt: job.completedAt, lastError: job.lastError } : null, counters: status.counters, errors: status.errors, isCurrent: status.isCurrent } });
  } catch (error) { return apiFailure(error); }
}

export async function POST(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const result = await enqueueTitleFit(campaignId);
    return Response.json({ data: { id: result.job.id, status: result.job.status, stage: result.job.current_stage, eligibleTitleFitLeads: result.eligible, promptVersionId: result.titlePrompt.id, icpProfileId: result.profile.id, companyFitJobId: result.companyJob.id } }, { status: 202 });
  } catch (error) {
    if (error instanceof TitleFitQueueError) return jsonError(error.message, ["already_running", "already_completed"].includes(error.code) ? 409 : 400);
    return apiFailure(error);
  }
}
