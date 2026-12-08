"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, LoaderCircle, RotateCcw, UserRoundCheck } from "lucide-react";

type Counters = { totalCompanyFitLeads: number; eligibleTitleFitLeads: number; titleFit: number; titleNoFit: number; titleNeedsReview: number; pendingTitleFit: number; failedTitleFit: number; processingTitleFit: number; llmCalls: number; cachedEvaluationsReused: number; uniqueTitleInputs: number };
type Status = { job: { id: string; status: string; totalRows: number | null; processedRows: number; currentBatch: number; retryCount: number; lastError: string | null } | null; counters: Counters; errors: Array<{ sourceRowNumber: number | null; errorType: string; errorMessage: string; isRetryable: boolean }>; isCurrent: boolean };
type Result = { lead_id: string; source_row_number: number; job_title: string | null; seniority: string | null; department: string | null; title_fit_status: string; title_fit_reason: string; title_fit_confidence: number | null; title_fit_evidence: Array<{ text: string; source: string }> | null; title_fit_missing_information: string[] | null; provider_name: string | null; model_name: string | null };
const empty: Counters = { totalCompanyFitLeads: 0, eligibleTitleFitLeads: 0, titleFit: 0, titleNoFit: 0, titleNeedsReview: 0, pendingTitleFit: 0, failedTitleFit: 0, processingTitleFit: 0, llmCalls: 0, cachedEvaluationsReused: 0, uniqueTitleInputs: 0 };

export function PersistedTitleFit({ campaignId }: { campaignId: string }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const response = await fetch(`/api/campaigns/${campaignId}/title-fit`, { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.error?.message || "Title-fit status could not be loaded.");
    setStatus(body.data as Status);
    if (body.data?.job?.status === "completed" && body.data?.isCurrent) {
      const resultResponse = await fetch(`/api/campaigns/${campaignId}/title-fit/results?limit=10&offset=0`, { cache: "no-store" });
      const resultBody = await resultResponse.json();
      if (resultResponse.ok) setResults((resultBody.data?.rows ?? []) as Result[]);
    }
    setError("");
  }, [campaignId]);
  useEffect(() => { const timer = setTimeout(() => { void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Title-fit status could not be loaded.")).finally(() => setLoading(false)); }, 0); return () => clearTimeout(timer); }, [load]);
  const job = status?.job;
  const running = ["queued", "running", "retrying"].includes(job?.status ?? "");
  useEffect(() => { if (!running) return; const timer = setInterval(() => void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Title-fit status could not be refreshed.")), 2500); return () => clearInterval(timer); }, [running, load]);
  const start = async () => {
    setStarting(true); setError("");
    try { const response = await fetch(`/api/campaigns/${campaignId}/title-fit`, { method: "POST" }); const body = await response.json(); if (!response.ok) throw new Error(body?.error?.message || "Title-fit evaluation could not start."); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Title-fit evaluation could not start."); }
    finally { setStarting(false); }
  };
  const counters = status?.counters ?? empty;
  const metrics: Array<[keyof Counters, string]> = [["totalCompanyFitLeads", "Company-fit leads"], ["eligibleTitleFitLeads", "Eligible for title fit"], ["titleFit", "Title fit"], ["titleNoFit", "Title no fit"], ["titleNeedsReview", "Title needs review"], ["pendingTitleFit", "Pending title evaluations"], ["processingTitleFit", "Processing title-fit jobs"], ["failedTitleFit", "Failed title evaluations"], ["llmCalls", "Actual LLM calls"], ["cachedEvaluationsReused", "Cached outcomes reused"]];
  const completed = job?.status === "completed" && status?.isCurrent;
  const failed = job?.status === "failed";
  return <section className="mt-5 rounded-2xl border border-indigo-200 bg-indigo-50/30 p-5 shadow-sm sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-start gap-3"><span className="flex size-9 items-center justify-center rounded-xl bg-indigo-100 text-indigo-700"><UserRoundCheck className="size-5" /></span><div><h2 className="font-semibold text-slate-900">Title-fit evaluation</h2><p className="mt-1 max-w-3xl text-sm leading-6 text-slate-600">A separate stage using the active editable title prompt and ICP. Only leads with current company-fit results of fit enter this stage; company-fit evidence is not used as title evidence.</p></div></div>{job ? <span className={`rounded-full px-3 py-1 text-xs font-semibold ${failed ? "bg-rose-50 text-rose-700" : completed ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>{job.status}</span> : null}</div>
    {error ? <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p> : null}
    {job?.lastError ? <p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{job.lastError}</p> : null}
    {loading ? <div className="mt-4 h-20 animate-pulse rounded-xl bg-slate-100" aria-label="Loading title-fit status" /> : <>
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{metrics.map(([key, label]) => <article key={key} className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-950">{counters[key].toLocaleString()}</p></article>)}</div>
      {running ? <p className="mt-4 flex items-center gap-2 text-sm text-blue-800"><LoaderCircle className="size-4 animate-spin" />Processed {job?.processedRows.toLocaleString()} of {job?.totalRows?.toLocaleString() ?? "…"} eligible leads · attempt {(job?.retryCount ?? 0) + 1}</p> : null}
      {completed ? <p className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900"><CheckCircle2 className="size-4 shrink-0" />Title decisions and evidence are persisted separately with the exact prompt and ICP versions.</p> : null}
      {failed ? <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3"><p className="flex items-start gap-2 text-sm text-rose-900"><AlertTriangle className="mt-0.5 size-4 shrink-0" />Committed batches remain saved. Retry resumes at the last checkpoint.</p><button onClick={() => void start()} disabled={starting} className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-800 disabled:opacity-50"><RotateCcw className="size-3.5" />Retry title fit</button></div> : null}
      {(!job || (job.status === "completed" && !status?.isCurrent)) && counters.eligibleTitleFitLeads > 0 ? <button onClick={() => void start()} disabled={starting} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><UserRoundCheck className="size-4" />{starting ? "Queueing…" : "Start title-fit evaluation"}</button> : null}
      {counters.eligibleTitleFitLeads === 0 ? <p className="mt-4 text-sm text-slate-500">No current company-fit leads are eligible. Complete the active company-fit stage and ensure both active prompts use the same ICP.</p> : null}
      {completed ? <div className="mt-5"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-slate-900">Recent title-fit outcomes</h3><Link href={`/api/campaigns/${campaignId}/title-fit/results`} className="text-xs font-semibold text-indigo-700 hover:text-indigo-900">Results API</Link></div><ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">{results.map((item) => <li key={item.lead_id} className="px-4 py-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold text-slate-800">{item.job_title || `Source row ${item.source_row_number}`}{item.seniority || item.department ? <span className="ml-2 font-normal text-slate-500">{[item.seniority, item.department].filter(Boolean).join(" · ")}</span> : null}</span><span className={`rounded-full px-2 py-1 text-xs font-semibold ${item.title_fit_status === "fit" ? "bg-emerald-50 text-emerald-800" : item.title_fit_status === "no_fit" ? "bg-slate-100 text-slate-700" : item.title_fit_status === "error" ? "bg-rose-50 text-rose-700" : "bg-amber-50 text-amber-800"}`}>{item.title_fit_status.replaceAll("_", " ")}</span></div><p className="mt-1 text-sm text-slate-600">{item.title_fit_reason}</p>{item.title_fit_evidence?.length ? <p className="mt-1 text-xs text-slate-500">Evidence: {item.title_fit_evidence.map((entry) => `${entry.source}: ${entry.text}`).join(" · ")}</p> : null}{item.title_fit_missing_information?.length ? <p className="mt-1 text-xs text-amber-800">Missing: {item.title_fit_missing_information.join(", ")}</p> : null}<p className="mt-1 text-[10px] text-slate-400">{item.provider_name ?? "Provider unavailable"} / {item.model_name ?? "model unavailable"}</p></li>)}{results.length === 0 ? <li className="px-4 py-3 text-sm text-slate-500">No title-fit results are available yet.</li> : null}</ul></div> : null}
      {status?.errors.length ? <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4"><h3 className="text-sm font-semibold text-amber-950">Title-fit issues ({status.errors.length})</h3><ul className="mt-2 space-y-2">{status.errors.map((item, index) => <li key={`${item.sourceRowNumber}-${item.errorType}-${index}`} className="text-sm text-amber-900">{item.sourceRowNumber ? `Row ${item.sourceRowNumber}: ` : "Job: "}{item.errorMessage}</li>)}</ul></div> : null}
    </>}
  </section>;
}
