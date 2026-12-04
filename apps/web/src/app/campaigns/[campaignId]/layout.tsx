import type { ReactNode } from "react";
import { DetailHeader } from "@/components/campaigns/detail-header";
import { getCampaignSummary, isDemoCampaign } from "@/lib/mock/demo-data";
import { getCampaign } from "@roister/database";

export default async function CampaignLayout({ children, params }: { children: ReactNode; params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const isDemo = isDemoCampaign(campaignId);
  const demoCampaign = isDemo ? getCampaignSummary(campaignId) : undefined;
  let persistedCampaign;
  if (!isDemo) {
    try { persistedCampaign = await getCampaign(campaignId); } catch { /* API states the configuration or connection error on data pages. */ }
  }
  const campaign = demoCampaign ?? (persistedCampaign ? { id: persistedCampaign.id, name: persistedCampaign.name, status: persistedCampaign.status, createdAt: persistedCampaign.createdAt.toISOString(), leadCount: 0 } : undefined);
  return <>
    <DetailHeader campaign={campaign} campaignId={campaignId} isDemo={isDemo} />
    {children}
  </>;
}
