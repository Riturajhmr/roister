import { ArrowRight, BadgeCheck, Building2, CheckCircle2, Download, Mail, ShieldAlert, Users } from "lucide-react";
import Link from "next/link";
import { demoMetrics } from "@/lib/mock/demo-data";
import { BackendUnavailable } from "@/components/campaigns/backend-unavailable";
import { PageHeading } from "@/components/ui/page-heading";
import { EmptyState } from "@/components/ui/empty-state";

const metrics = [
  { label: "Leads imported", key: "imported", icon: Download, tone: "blue" },
  { label: "After cleaning", key: "afterCleaning", icon: CheckCircle2, tone: "slate" },
  { label: "Company fit", key: "companyFit", icon: Building2, tone: "violet" },
  { label: "Title fit", key: "titleFit", icon: Users, tone: "violet" },
  { label: "Personal email drops", key: "personalEmailDrops", icon: Mail, tone: "amber" },
  { label: "Domain mismatch", key: "domainMismatchDrops", icon: ShieldAlert, tone: "amber" },
  { label: "Final qualified leads", key: "qualified", icon: BadgeCheck, tone: "green" },
] as const;
const iconTone: Record<string, string> = { blue: "bg-blue-50 text-blue-700", slate: "bg-slate-100 text-slate-600", violet: "bg-violet-50 text-violet-700", amber: "bg-amber-50 text-amber-700", green: "bg-emerald-50 text-emerald-700" };

export function CampaignOverview({ isDemo, hasResults }: { isDemo: boolean; hasResults: boolean }) {
  if (!isDemo) return <BackendUnavailable />;
  if (!hasResults) return <EmptyState title="No results for this failed example" description="This demo campaign only illustrates an interrupted job. No lead qualification results are attached to it." />;
  return <>
    <PageHeading title="Campaign overview" description="A high-level view of lead processing results and data quality." action={<Link href="/campaigns/demo-honeybadger/processing" className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">View processing <ArrowRight className="size-4" /></Link>} />
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {metrics.map(({ label, key, icon: Icon, tone }) => <article key={key} className={`rounded-2xl border p-4 shadow-sm ${tone === "green" ? "border-emerald-200 bg-emerald-50/60" : "border-slate-200 bg-white"}`}>
        <div className="flex items-center justify-between gap-3"><p className="text-xs font-semibold text-slate-500">{label}</p><span className={`flex size-8 items-center justify-center rounded-lg ${iconTone[tone]}`}><Icon aria-hidden="true" className="size-4" /></span></div>
        <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-950 tabular-nums">{demoMetrics[key].toLocaleString()}</p>
      </article>)}
    </div>
    <section className="mt-7 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 sm:px-6"><div><h2 className="font-semibold text-slate-900">Processing breakdown</h2><p className="mt-1 text-xs text-slate-500">Illustrative outcomes from this demo campaign</p></div><Link href="/campaigns/demo-honeybadger/leads" className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-900">View leads <ArrowRight className="size-4" /></Link></div>
      <div className="divide-y divide-slate-100 px-5 sm:px-6">
        {demoMetrics.processingBreakdown.map((item) => <div key={item.label} className="flex items-center justify-between gap-4 py-3.5 text-sm"><span className="text-slate-600">{item.label}</span><span className="font-semibold tabular-nums text-slate-900">{item.value.toLocaleString()}</span></div>)}
      </div>
    </section>
    <section className="mt-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex items-start gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><CheckCircle2 className="size-5" /></span><div><h2 className="font-semibold text-slate-900">Processing activity</h2><p className="mt-1 text-sm leading-6 text-slate-600">This is a development-only sample summary based on the supplied UI wireframe values. Live campaign events are not connected.</p><Link href="/campaigns/demo-honeybadger/processing" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 hover:text-blue-900">Review processing details <ArrowRight className="size-4" /></Link></div></div>
    </section>
  </>;
}
