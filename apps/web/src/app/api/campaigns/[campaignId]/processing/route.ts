import { getCampaign, getCampaignImportStatus } from "@roister/database";
import { apiFailure, jsonError } from "@/lib/api/http";
import { campaignIdSchema } from "@/lib/campaigns/service";

const emptyCounters = { totalDataRowsEncountered: 0, blankEmailRows: 0, malformedEmailRows: 0, duplicateEmailRows: 0, malformedCsvRows: 0, validUniqueEmailRowsRetained: 0, rowsSuccessfullyPersisted: 0, rowsNeedingReview: 0 };

export async function GET(_request: Request, context: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await context.params;
  if (!campaignIdSchema.safeParse(campaignId).success) return jsonError("Campaign ID must be a valid UUID.", 400);
  try {
    if (!await getCampaign(campaignId)) return jsonError("Campaign not found.", 404);
    const status = await getCampaignImportStatus(campaignId);
    if (!status) return Response.json({ data: { job: null, counters: emptyCounters, errors: [] } });
    return Response.json({ data: {
      job: { id: status.job.id, status: status.job.status, stage: status.job.currentStage, totalRows: status.job.totalRows, processedRows: status.job.processedRows, currentBatch: status.job.currentBatch, retryCount: status.job.retryCount, createdAt: status.job.createdAt, completedAt: status.job.completedAt },
      counters: { ...emptyCounters, ...(status.counters ?? {}) }, errors: status.errors,
    } });
  } catch (error) { return apiFailure(error); }
}
