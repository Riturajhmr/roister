import { and, count, desc, eq, like } from "drizzle-orm";
import { getDatabase } from "./connection.js";
import { campaigns, campaignFiles, leads, processingCheckpoints, processingErrors, processingJobs, type NewCampaign, type NewCampaignFile } from "./schema/tables.js";

export async function createCampaign(input: Pick<NewCampaign, "name">) {
  const [campaign] = await getDatabase().insert(campaigns).values({ name: input.name }).returning();
  return campaign;
}

export async function listCampaigns() {
  return getDatabase().select({ id: campaigns.id, name: campaigns.name, status: campaigns.status, createdAt: campaigns.createdAt, updatedAt: campaigns.updatedAt, completedAt: campaigns.completedAt, leadCount: count(leads.id).mapWith(Number) }).from(campaigns).leftJoin(leads, eq(leads.campaignId, campaigns.id)).groupBy(campaigns.id).orderBy(desc(campaigns.createdAt));
}

export async function getCampaignImportStatus(campaignId: string) {
  const db = getDatabase();
  const [job] = await db.select().from(processingJobs).where(and(eq(processingJobs.campaignId, campaignId), like(processingJobs.idempotencyKey, "csv-import:%"))).orderBy(desc(processingJobs.createdAt)).limit(1);
  if (!job) return null;
  const [checkpoint] = await db.select().from(processingCheckpoints).where(eq(processingCheckpoints.processingJobId, job.id)).limit(1);
  const errors = await db.select({ sourceRowNumber: processingErrors.sourceRowNumber, errorType: processingErrors.errorType, errorMessage: processingErrors.errorMessage, isRetryable: processingErrors.isRetryable, createdAt: processingErrors.createdAt }).from(processingErrors).where(eq(processingErrors.processingJobId, job.id)).orderBy(desc(processingErrors.createdAt)).limit(25);
  return { job, counters: checkpoint?.checkpointData ?? null, errors };
}

export async function getCampaign(id: string) {
  const [campaign] = await getDatabase().select().from(campaigns).where(eq(campaigns.id, id)).limit(1);
  return campaign ?? null;
}

export async function listCampaignFiles(campaignId: string) {
  return getDatabase().select().from(campaignFiles).where(eq(campaignFiles.campaignId, campaignId)).orderBy(desc(campaignFiles.createdAt));
}

export async function saveCampaignFile(input: NewCampaignFile) {
  const [file] = await getDatabase().insert(campaignFiles).values(input).returning();
  return file;
}

export async function markCampaignFileFailed(id: string) {
  await getDatabase().update(campaignFiles).set({ uploadStatus: "failed" }).where(eq(campaignFiles.id, id));
}
