import type { CampaignSummary } from "@/lib/mock/demo-data";

/** API boundary for the campaign UI. No backend endpoints are connected yet. */
export interface CampaignApiClient {
  listCampaigns(): Promise<CampaignSummary[]>;
  createCampaign(input: { name: string; csv: File; icpPdf: File }): Promise<CampaignSummary>;
}

export class CampaignApiUnavailableError extends Error {
  constructor() {
    super("Campaign APIs are not available yet.");
    this.name = "CampaignApiUnavailableError";
  }
}

export const campaignApi: CampaignApiClient = {
  async listCampaigns() {
    throw new CampaignApiUnavailableError();
  },
  async createCampaign() {
    throw new CampaignApiUnavailableError();
  },
};
