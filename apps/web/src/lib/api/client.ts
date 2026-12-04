import type { CampaignSummary } from "@/lib/mock/demo-data";

/** API boundary for the campaign UI. No backend endpoints are connected yet. */
export interface CampaignApiClient {
  listCampaigns(): Promise<CampaignSummary[]>;
  createCampaign(input: { name: string }): Promise<CampaignSummary>;
  uploadFile(campaignId: string, role: "leads_csv" | "icp_pdf", file: File): Promise<unknown>;
  enqueueImport(campaignId: string): Promise<{ id: string; status: string; stage: string }>;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error?.message || "The request could not be completed.");
  return body.data as T;
}

export const campaignApi: CampaignApiClient = {
  listCampaigns() { return request<CampaignSummary[]>("/api/campaigns", { cache: "no-store" }); },
  createCampaign(input) {
    return request<CampaignSummary>("/api/campaigns", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
  },
  uploadFile(campaignId, role, file) {
    const form = new FormData(); form.set("role", role); form.set("file", file);
    return request(`/api/campaigns/${campaignId}/files`, { method: "POST", body: form });
  },
  enqueueImport(campaignId) {
    return request(`/api/campaigns/${campaignId}/process`, { method: "POST" });
  },
};
