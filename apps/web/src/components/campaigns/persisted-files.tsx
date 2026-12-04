"use client";

import { useEffect, useState } from "react";
import { FileCheck2, FileSpreadsheet, FileText, RefreshCw } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeading } from "@/components/ui/page-heading";

const sizeLabel = (size: number) => size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;
type PersistedFile = { id: string; originalFilename: string; fileType: "csv" | "icp_pdf"; fileSize: number; createdAt: string; uploadStatus: string };

export function PersistedFiles({ campaignId }: { campaignId: string }) {
  const [files, setFiles] = useState<PersistedFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [extracting, setExtracting] = useState(false);
  const [extractMessage, setExtractMessage] = useState("");
  useEffect(() => {
    fetch(`/api/campaigns/${campaignId}/files`, { cache: "no-store" }).then(async (response) => {
      const body = await response.json(); if (!response.ok) throw new Error(body?.error?.message || "Files could not be loaded."); setFiles(body.data as PersistedFile[]);
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Files could not be loaded.")).finally(() => setLoading(false));
  }, [campaignId]);
  const startExtraction = async (sourceFileId: string) => {
    setExtracting(true); setExtractMessage("");
    try { const response = await fetch(`/api/campaigns/${campaignId}/icp`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sourceFileId }) }); const body = await response.json(); if (!response.ok) throw new Error(body?.error?.message || "Could not start extraction."); setExtractMessage("ICP extraction queued. Open Prompts to review progress and results."); }
    catch (reason) { setExtractMessage(reason instanceof Error ? reason.message : "Could not start extraction."); }
    finally { setExtracting(false); }
  };
  return <>
    <PageHeading title="Campaign files" description="Persisted source file metadata for this campaign. Files remain private in object storage." />
    {extractMessage ? <p className="mb-3 rounded-lg bg-blue-50 p-3 text-sm text-blue-900" role="status">{extractMessage}</p> : null}
    {error ? <section className="rounded-2xl border border-rose-200 bg-white p-6" role="alert"><p className="text-sm text-rose-800">{error}</p><button onClick={() => location.reload()} className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-blue-700"><RefreshCw className="size-4" />Retry</button></section> : loading ? <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6" aria-label="Loading files"><div className="h-12 animate-pulse rounded-lg bg-slate-100" /><div className="h-12 animate-pulse rounded-lg bg-slate-100" /></div> : files.length ? <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="divide-y divide-slate-100">{files.map((file) => { const Icon = file.fileType === "csv" ? FileSpreadsheet : FileText; return <div key={file.id} className="flex flex-wrap items-center gap-4 px-5 py-4 sm:px-6"><span className="flex size-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600"><Icon aria-hidden="true" className="size-5" /></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-slate-900">{file.originalFilename}</p><p className="mt-1 text-xs text-slate-500">{file.fileType === "csv" ? "Leads CSV" : "ICP PDF"} · {sizeLabel(file.fileSize)} · {new Date(file.createdAt).toLocaleString()}</p></div>{file.fileType === "icp_pdf" && file.uploadStatus === "uploaded" ? <button disabled={extracting} onClick={() => void startExtraction(file.id)} className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{extracting ? "Queueing…" : "Extract ICP"}</button> : null}<span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800"><FileCheck2 className="size-3.5" />{file.uploadStatus}</span></div>; })}</div></div> : <EmptyState title="No uploaded files" description="Files attached to this campaign will appear here once their upload and database record are complete." />}
  </>;
}
