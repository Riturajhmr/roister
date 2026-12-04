import { z } from "zod";

export const campaignCreateSchema = z.object({ name: z.string().trim().min(1).max(120) }).strict();
export const campaignIdSchema = z.string().uuid();

export async function createCampaignRecord<T>(input: unknown, create: (name: string) => Promise<T>) {
  const parsed = campaignCreateSchema.parse(input);
  return create(parsed.name);
}

export function listCampaignRecords<T>(list: () => Promise<T[]>) { return list(); }

export async function getCampaignRecord<T>(id: string, get: (id: string) => Promise<T | null | undefined>) {
  const parsedId = campaignIdSchema.parse(id);
  return await get(parsedId) ?? null;
}
