import { desc, eq } from "drizzle-orm";
import { getDatabase } from "./connection.js";
import { campaigns, campaignFiles, type NewCampaign, type NewCampaignFile } from "./schema/tables.js";

export async function createCampaign(input: Pick<NewCampaign, "name">) {
  const [campaign] = await getDatabase().insert(campaigns).values({ name: input.name }).returning();
  return campaign;
}

export async function listCampaigns() {
  return getDatabase().select().from(campaigns).orderBy(desc(campaigns.createdAt));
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
