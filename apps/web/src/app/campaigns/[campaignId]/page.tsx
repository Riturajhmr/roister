import { CampaignOverview } from "@/components/campaigns/campaign-overview";
import { hasDemoResults, isDemoCampaign } from "@/lib/mock/demo-data";
import { PersistedOverview } from "@/components/campaigns/persisted-overview";

export default async function CampaignOverviewPage({ params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  return isDemoCampaign(campaignId) ? <CampaignOverview isDemo hasResults={hasDemoResults(campaignId)} /> : <PersistedOverview campaignId={campaignId} />;
}
