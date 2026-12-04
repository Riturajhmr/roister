import { CampaignOverview } from "@/components/campaigns/campaign-overview";
import { hasDemoResults, isDemoCampaign } from "@/lib/mock/demo-data";

export default async function CampaignOverviewPage({ params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  return <CampaignOverview isDemo={isDemoCampaign(campaignId)} hasResults={hasDemoResults(campaignId)} />;
}
