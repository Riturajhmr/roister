"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, CheckCircle2, Clock3, LoaderCircle, RotateCcw } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";
import { PersistedCompanyFit } from "@/components/campaigns/persisted-company-fit";
import { PersistedTitleFit } from "@/components/campaigns/persisted-title-fit";
import { PersistedValidation } from "@/components/campaigns/persisted-validation";
import { PersistedFinalQualification } from "@/components/campaigns/persisted-final-qualification";

type Counters = { totalDataRowsEncountered: number; blankEmailRows: number; malformedEmailRows: number; duplicateEmailRows: number; malformedCsvRows: number; validUniqueEmailRowsRetained: number; rowsSuccessfullyPersisted: number; rowsNeedingReview: number };
type Job = { id: string; status: "queued" | "running" | "retrying" | "completed" | "failed" | "cancelled"; stage: string | null; totalRows: number | null; processedRows: number; currentBatch: number; retryCount: number; createdAt: string; completedAt: string | null };
type ImportStatus = { job: Job | null; counters: Counters; errors: Array<{ sourceRowNumber: number | null; errorType: string; errorMessage: string; isRetryable: boolean; createdAt: string }> };
const initialCounters: Counters = { totalDataRowsEncountered: 0, blankEmailRows: 0, malformedEmailRows: 0, duplicateEmailRows: 0, malformedCsvRows: 0, validUniqueEmailRowsRetained: 0, rowsSuccessfullyPersisted: 0, rowsNeedingReview: 0 };
const metrics: Array<[keyof Counters, string]> = [["totalDataRowsEncountered", "Data rows encountered"], ["blankEmailRows", "Blank email"], ["malformedEmailRows", "Malformed email"], ["duplicateEmailRows", "Duplicate email"], ["malformedCsvRows", "Malformed CSV rows"], ["validUniqueEmailRowsRetained", "Valid unique leads retained"], ["rowsSuccessfullyPersisted", "Rows persisted"], ["rowsNeedingReview", "Rows needing review"]];

export function PersistedProcessing({ campaignId }: { campaignId: string }) {
  const [status, setStatus] = useState<ImportStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retrying, setRetrying] = useState(false);
  const load = useCallback(() => {
    fetch(`/api/campaigns/${campaignId}/processing`, { cache: "no-store" }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message || "Import status could not be loaded.");
      setStatus(body.data as ImportStatus); setError("");
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Import status could not be loaded.")).finally(() => setLoading(false));
  }, [campaignId]);
  useEffect(() => {
    void load();
  }, [load]);
  const retry = async () => {
    setRetrying(true); setError("");
    try { const response = await fetch(`/api/campaigns/${campaignId}/process`, { method: "POST" }); const body = await response.json(); if (!response.ok) throw new Error(body?.error?.message || "Import could not be restarted."); load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Import could not be restarted."); }
    finally { setRetrying(false); }
  };
  const job = status?.job;
  const running = job?.status === "running" || job?.status === "queued" || job?.status === "retrying";
  const failed = job?.status === "failed";
  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => { void load(); }, 2500);
    return () => window.clearInterval(interval);
  }, [running, load]);
  return <>
    <PageHeading title="CSV import" description="The worker streams and validates the uploaded lead list in database-backed batches." action={<Link href={`/campaigns/${campaignId}/files`} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"><ArrowLeft className="size-4" />Files</Link>} />
    {error ? <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800" role="alert">{error}</p> : null}
    {loading ? <div className="h-40 animate-pulse rounded-2xl bg-slate-100" aria-label="Loading import status" /> : !job ? <section className="rounded-2xl border border-slate-200 bg-white p-6"><p className="font-semibold text-slate-900">Import is not queued</p><p className="mt-1 text-sm text-slate-600">Upload the leads CSV and start its import from campaign setup.</p></section> : <>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center"><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">CSV import job</p><h2 className="mt-1 text-lg font-semibold text-slate-950">{failed ? "Import failed" : job.status === "completed" ? "CSV import complete" : "Importing leads"}</h2><p className="mt-1 text-xs text-slate-500">Attempt {job.retryCount + 1} · Batch {job.currentBatch.toLocaleString()}</p></div><span className={`w-fit rounded-full px-3 py-1 text-xs font-semibold ${failed ? "bg-rose-50 text-rose-700" : job.status === "completed" ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>{job.status}</span></div>
        {running ? <div className="mt-7 flex items-center gap-2 rounded-xl bg-blue-50 p-3.5 text-sm text-blue-900"><LoaderCircle className="size-4 animate-spin" /><span>{job.processedRows.toLocaleString()} data rows processed so far. The total becomes final when the stream ends.</span></div> : null}
        <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{metrics.map(([key, label]) => <article key={key} className="rounded-xl border border-slate-200 p-3.5"><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-1 text-xl font-semibold tabular-nums text-slate-950">{(status?.counters?.[key] ?? initialCounters[key]).toLocaleString()}</p></article>)}</div>
        {job.status === "completed" ? <div className="mt-5 flex items-start gap-2 rounded-xl bg-emerald-50 p-3.5 text-sm text-emerald-900"><CheckCircle2 className="mt-0.5 size-4 shrink-0" /><p>CSV import finished. Further cleaning and qualification stages are not part of this phase.</p></div> : null}
        {failed ? <div className="mt-5 flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 sm:flex-row sm:items-center sm:justify-between"><p className="flex items-start gap-2 text-sm text-rose-900"><AlertTriangle className="mt-0.5 size-4 shrink-0" />Previously committed batches remain saved. Retry resumes from the last checkpoint.</p><button type="button" onClick={retry} disabled={retrying} className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-lg border border-rose-200 bg-white px-3.5 text-sm font-semibold text-rose-800 disabled:opacity-60"><RotateCcw className="size-4" />{retrying ? "Queueing…" : "Retry import"}</button></div> : running ? <p className="mt-5 flex items-center gap-2 text-xs text-slate-500"><LoaderCircle className="size-4 animate-spin" />Status refreshes automatically while the worker is active.</p> : null}
      </section>
      {status?.errors.length ? <section className="mt-5 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-200 px-5 py-4"><h2 className="font-semibold text-slate-900">Import issues</h2><p className="mt-1 text-xs text-slate-500">Malformed rows are retained with an error status for audit.</p></div><ul className="divide-y divide-slate-100">{status.errors.map((item, index) => <li key={`${item.sourceRowNumber}-${item.errorType}-${index}`} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm"><span className="text-slate-700">{item.errorMessage}</span><span className="text-xs text-slate-500">{item.sourceRowNumber ? `Row ${item.sourceRowNumber}` : "Job"}</span></li>)}</ul></section> : null}
      <PersistedCompanyFit campaignId={campaignId} importCompleted={job.status === "completed"} />
      {job.status === "completed" ? <PersistedTitleFit campaignId={campaignId} /> : null}
      {job.status === "completed" ? <PersistedValidation campaignId={campaignId} /> : null}
      {job.status === "completed" ? <PersistedFinalQualification campaignId={campaignId} /> : null}
    </>}
    <p className="mt-5 flex items-center gap-1.5 text-xs text-slate-500"><Clock3 className="size-3.5" />Company-fit `fit` results are the only leads eligible for the future title-fit stage.</p>
  </>;
}
