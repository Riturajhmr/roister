import Link from "next/link";
import { AlertTriangle, ArrowLeft, Check, Circle, Clock3, RotateCcw } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { isDemoCampaign } from "@/lib/mock/demo-data";
import { PersistedProcessing } from "@/components/campaigns/persisted-processing";

const stages = ["Import", "Clean", "Company Fit", "Title Fit", "Finalize"];

export default async function ProcessingPage({ params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  if (!isDemoCampaign(campaignId)) return <PersistedProcessing campaignId={campaignId} />;
  const failed = campaignId === "demo-uq";
  const current = failed ? 1 : 2;
  const progress = failed ? 34 : 62;
  const counts = failed ? { imported: 8_215, cleaned: 0, company: 0, title: 0 } : { imported: 12_430, cleaned: 11_902, company: 2_318, title: 0 };
  return <>
    <PageHeading title="Processing progress" description="Follow campaign stages and the work completed so far." action={<Link href={`/campaigns/${campaignId}`} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"><ArrowLeft className="size-4" />Overview</Link>} />
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
      <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center"><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Current job</p><h2 className="mt-1 text-lg font-semibold text-slate-950">{failed ? "Cleaning stopped" : "Processing campaign"}</h2></div><span className={`w-fit rounded-full px-3 py-1 text-xs font-semibold ${failed ? "bg-rose-50 text-rose-700" : "bg-blue-50 text-blue-700"}`}>{failed ? "Failed" : "Processing"}</span></div>
      <ol className="mt-8 grid grid-cols-5 gap-1 sm:gap-3" aria-label="Processing stages">
        {stages.map((stage, index) => {
          const done = index < current;
          const active = index === current;
          return <li key={stage} className="relative text-center">
            {index < stages.length - 1 ? <span className={`absolute left-1/2 top-3.5 hidden h-0.5 w-full sm:block ${done ? "bg-blue-600" : "bg-slate-200"}`} /> : null}
            <span className={`relative mx-auto flex size-7 items-center justify-center rounded-full border-2 ${done ? "border-blue-700 bg-blue-700 text-white" : active && failed ? "border-rose-500 bg-white text-rose-600" : active ? "border-blue-600 bg-white text-blue-700" : "border-slate-300 bg-white text-slate-400"}`}>
              {done ? <Check className="size-4" /> : active && failed ? <AlertTriangle className="size-3.5" /> : active ? <span className="size-2.5 rounded-full bg-blue-600" /> : <Circle className="size-3" />}
            </span>
            <span className={`mt-2 block text-[10px] font-medium sm:text-xs ${active ? "text-slate-900" : "text-slate-500"}`}>{stage}</span>
          </li>;
        })}
      </ol>
      <div className="mt-8">
        <div className="mb-2 flex items-center justify-between text-sm"><span className="font-medium text-slate-700">{failed ? "Progress before interruption" : "Processing leads"}</span><span className="font-semibold tabular-nums text-slate-900">{progress}%</span></div>
        <div className="h-2.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Campaign processing progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><div className={`h-full rounded-full ${failed ? "bg-rose-500" : "bg-blue-600"}`} style={{ width: `${progress}%` }} /></div>
      </div>
      <div className="mt-6 grid grid-cols-2 divide-x divide-y divide-slate-200 rounded-xl border border-slate-200 sm:grid-cols-4 sm:divide-y-0">
        {[{ label: "Leads imported", value: counts.imported }, { label: "After cleaning", value: counts.cleaned }, { label: "Companies scored", value: counts.company }, { label: "Titles scored", value: counts.title }].map((item) => <div key={item.label} className="p-3.5 sm:p-4"><p className="text-[11px] leading-4 text-slate-500">{item.label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-950">{item.value.toLocaleString()}</p></div>)}
      </div>
    </section>

    {failed ? <section className="mt-5 flex flex-col gap-4 rounded-2xl border border-rose-200 bg-rose-50/70 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
      <div className="flex gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-white text-rose-700"><AlertTriangle className="size-5" /></span><div><h2 className="font-semibold text-rose-950">Example failure state</h2><p className="mt-1 max-w-2xl text-sm leading-6 text-rose-900">This demo shows how a worker interruption during cleaning could be presented. The actual error and retry API are not connected, and this is not a real job failure.</p><p className="mt-3 flex items-center gap-1.5 text-xs font-medium text-rose-800"><Clock3 className="size-3.5" />Earlier imported progress remains committed in this example</p></div></div>
      <button type="button" disabled title="Retry is unavailable until backend job APIs are connected" className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-rose-200 bg-white px-3.5 text-sm font-semibold text-rose-400 disabled:cursor-not-allowed"><RotateCcw className="size-4" />Retry unavailable</button>
    </section> : <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"><div className="flex items-start gap-3"><span className="flex size-9 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><Clock3 className="size-5" /></span><div><h2 className="font-semibold text-slate-900">Processing history</h2><p className="mt-1 text-sm leading-6 text-slate-600">Import and cleaning are complete in this sample. Company-fit evaluation is in progress; title fit follows only for companies that pass.</p></div></div></section>}
    <p className="mt-5 text-xs text-slate-500">Progress shown here is illustrative demo data. The worker is not connected to the web application.</p>
  </>;
}
