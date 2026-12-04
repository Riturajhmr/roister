import type { ReactNode } from "react";
import { DetailHeader } from "@/components/campaigns/detail-header";
import { getCampaignSummary, isDemoCampaign } from "@/lib/mock/demo-data";

export default async function CampaignLayout({ children, params }: { children: ReactNode; params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const demoCampaign = isDemoCampaign(campaignId) ? getCampaignSummary(campaignId) : undefined;
  return <>
    <DetailHeader campaign={demoCampaign} campaignId={campaignId} />
    {children}
  </>;
}
