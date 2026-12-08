import { LeadsTable } from "@/components/leads/leads-table";
import { PageHeading } from "@/components/ui/page-heading";
import { demoLeads, hasDemoResults, isDemoCampaign } from "@/lib/mock/demo-data";
import { EmptyState } from "@/components/ui/empty-state";
import { PersistedFinalLeads } from "@/components/leads/persisted-final-leads";

export default async function LeadsPage({ params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  if (!isDemoCampaign(campaignId)) return <><PageHeading title="Leads" description="Review current final decisions and inspect the stage evidence behind each result." /><PersistedFinalLeads campaignId={campaignId} /></>;
  if (!hasDemoResults(campaignId)) return <EmptyState title="No lead results in this example" description="This failed-job example has not produced lead results. It only demonstrates the processing error and retry state." />;
  return <>
    <PageHeading title="Leads" description="Review company and title fit results, filter records, and export qualified leads." />
    <LeadsTable leads={demoLeads} />
  </>;
}
