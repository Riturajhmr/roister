import { FileCheck2, FileSpreadsheet, FileText } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { hasDemoResults, isDemoCampaign, demoFiles } from "@/lib/mock/demo-data";
import { EmptyState } from "@/components/ui/empty-state";
import { PersistedFiles } from "@/components/campaigns/persisted-files";

export default async function CampaignFilesPage({ params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  if (!isDemoCampaign(campaignId)) return <PersistedFiles campaignId={campaignId} />;
  if (!hasDemoResults(campaignId)) return <EmptyState title="No files in this example" description="This failed-job example has no sample file records. Live campaign files are not connected." />;
  return <>
    <PageHeading title="Campaign files" description="Source files associated with this campaign." />
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="divide-y divide-slate-100">
        {demoFiles.map((file) => {
          const Icon = file.type === "Leads CSV" ? FileSpreadsheet : FileText;
          return <div key={file.name} className="flex flex-wrap items-center gap-4 px-5 py-4 sm:px-6">
            <span className="flex size-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><Icon aria-hidden="true" className="size-5" /></span>
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-slate-900">{file.name}</p><p className="mt-1 text-xs text-slate-500">{file.type} · {file.size}</p></div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800"><FileCheck2 className="size-3.5" />{file.status}</span>
          </div>;
        })}
      </div>
      <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-3 text-xs text-slate-500 sm:px-6">These file names and statuses are demo placeholders. No source file is stored or uploaded by this UI.</div>
    </div>
  </>;
}
