import Link from "next/link";
import { ArrowDownRight, ArrowRight, Ellipsis, Plus } from "lucide-react";
import { demoCampaigns } from "@/lib/mock/demo-data";
import { DemoBanner } from "@/components/ui/demo-banner";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeading } from "@/components/ui/page-heading";
import { StatusBadge } from "@/components/ui/status-badge";

const buttonClass = "inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 focus-visible:outline-blue-700";

export function DashboardPage() {
  const developmentDemo = process.env.NODE_ENV !== "production";
  const campaigns = developmentDemo ? demoCampaigns : [];
  return (
    <>
      <PageHeading
        eyebrow="Lead operations"
        title="Campaigns"
        description="Create campaigns to organize lead lists and qualify them against an Ideal Customer Profile."
        action={<Link href="/campaigns/new" className={buttonClass}><Plus aria-hidden="true" className="size-4" />Create campaign</Link>}
      />
      {developmentDemo ? <div className="mb-6"><DemoBanner>These campaign rows are illustrative development data. They are not stored in the database.</DemoBanner></div> : null}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <h2 className="font-semibold text-slate-900">All campaigns</h2>
            <p className="mt-1 text-xs text-slate-500">{campaigns.length ? `${campaigns.length} ${developmentDemo ? "demo campaigns" : "campaigns"}` : "Your campaigns will appear here."}</p>
          </div>
          <span className="text-xs font-medium text-slate-500">Recently created</span>
        </div>
        {campaigns.length ? <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse text-left">
            <thead><tr className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <th className="px-6 py-3.5">Campaign name</th><th className="px-5 py-3.5">Leads</th><th className="px-5 py-3.5">Status</th><th className="px-5 py-3.5">Created</th><th className="px-5 py-3.5 text-right">Actions</th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {campaigns.map((campaign) => <tr key={campaign.id} className="group hover:bg-slate-50/80">
                <td className="px-6 py-4"><Link className="font-semibold text-slate-900 hover:text-blue-700" href={`/campaigns/${campaign.id}`}>{campaign.name}</Link><p className="mt-1 text-xs text-slate-500">Qualification campaign</p></td>
                <td className="px-5 py-4 text-sm tabular-nums text-slate-700">{campaign.leadCount.toLocaleString()}</td>
                <td className="px-5 py-4"><StatusBadge status={campaign.status} /></td>
                <td className="px-5 py-4 text-sm text-slate-600">{campaign.createdAt}</td>
                <td className="px-5 py-4 text-right">
                  <details className="group/menu relative inline-block text-left">
                    <summary aria-label={`Actions for ${campaign.name}`} className="flex size-9 cursor-pointer list-none items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"><Ellipsis className="size-5" /></summary>
                    <div className="absolute right-0 z-10 mt-1 w-48 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
                      <Link href={`/campaigns/${campaign.id}`} className="flex items-center justify-between rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">Open overview <ArrowRight className="size-4" /></Link>
                      <Link href={`/campaigns/${campaign.id}/processing`} className="flex items-center justify-between rounded-lg px-3 py-2 text-sm text-slate-700 hover:bg-slate-50">View progress <ArrowDownRight className="size-4" /></Link>
                    </div>
                  </details>
                </td>
              </tr>)}
            </tbody>
          </table>
        </div> : <div className="p-5 sm:p-8"><EmptyState title="No campaigns yet" description="Create a campaign to start organizing a leads CSV and ICP PDF. Campaign creation and uploads will become available when the backend is connected." action={<Link href="/campaigns/new" className={buttonClass}><Plus className="size-4" />Prepare a campaign</Link>} /></div>}
        <div className="border-t border-slate-100 px-6 py-3 text-xs text-slate-500">Campaign data is not yet connected to the database.</div>
      </section>
    </>
  );
}
