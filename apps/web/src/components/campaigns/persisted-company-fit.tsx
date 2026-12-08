"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Building2, CheckCircle2, Clock3, LoaderCircle, RotateCcw } from "lucide-react";

type CompanyCounters = { totalRetainedLeads: number; uniqueCompanyEvaluationInputs: number; llmEvaluationsExecuted: number; cachedEvaluationsReused: number; companyFitResults: number; companyNoFitResults: number; companyNeedsReviewResults: number; pendingEvaluations: number; failedEvaluations: number };
type CompanyStatus = { job: { id: string; status: string; totalRows: number | null; processedRows: number; retryCount: number; lastError: string | null } | null; counters: CompanyCounters; errors: Array<{ sourceRowNumber: number | null; errorType: string; errorMessage: string; isRetryable: boolean }>; isCurrent: boolean };
type CompanyResult = { lead_id: string; company_name: string | null; source_row_number: number; company_fit_status: string; company_fit_reason: string; company_fit_confidence: number | null; company_fit_evidence: Array<{ field: string; value: string; relevance: string }> | null; company_fit_missing_information: string[] | null; provider_name: string | null; model_name: string | null };
const emptyCounters: CompanyCounters = { totalRetainedLeads: 0, uniqueCompanyEvaluationInputs: 0, llmEvaluationsExecuted: 0, cachedEvaluationsReused: 0, companyFitResults: 0, companyNoFitResults: 0, companyNeedsReviewResults: 0, pendingEvaluations: 0, failedEvaluations: 0 };

export function PersistedCompanyFit({ campaignId, importCompleted }: { campaignId: string; importCompleted: boolean }) {
  const [status, setStatus] = useState<CompanyStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [results, setResults] = useState<CompanyResult[]>([]);
  const load = useCallback(async () => {
    const response = await fetch(`/api/campaigns/${campaignId}/company-fit`, { cache: "no-store" });
    const body = await response.json();
    if (!response.ok) throw new Error(body?.error?.message || "Company-fit status could not be loaded.");
    setStatus(body.data as CompanyStatus | null);
    if (body.data?.job?.status === "completed") {
      const resultResponse = await fetch(`/api/campaigns/${campaignId}/company-fit/results?limit=10&offset=0`, { cache: "no-store" });
      const resultBody = await resultResponse.json();
      if (resultResponse.ok) setResults((resultBody.data?.rows ?? []) as CompanyResult[]);
    }
    setError("");
  }, [campaignId]);
  useEffect(() => { const timer = setTimeout(() => { void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Company-fit status could not be loaded.")).finally(() => setLoading(false)); }, 0); return () => clearTimeout(timer); }, [load]);
  const job = status?.job;
  const running = job?.status === "queued" || job?.status === "running" || job?.status === "retrying";
  useEffect(() => { if (!running) return; const timer = setInterval(() => void load().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Company-fit status could not be refreshed.")), 2500); return () => clearInterval(timer); }, [running, load]);
  const start = async () => {
    setStarting(true); setError("");
    try { const response = await fetch(`/api/campaigns/${campaignId}/company-fit`, { method: "POST" }); const body = await response.json(); if (!response.ok) throw new Error(body?.error?.message || "Company-fit processing could not start."); await load(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Company-fit processing could not start."); }
    finally { setStarting(false); }
  };
  const counters = status?.counters ?? emptyCounters;
  const items: Array<[keyof CompanyCounters, string]> = [["totalRetainedLeads", "Retained leads"], ["uniqueCompanyEvaluationInputs", "Unique company inputs processed"], ["llmEvaluationsExecuted", "LLM evaluations executed"], ["cachedEvaluationsReused", "Cached outcomes reused"], ["companyFitResults", "Company fit"], ["companyNoFitResults", "Company no fit"], ["companyNeedsReviewResults", "Needs review"], ["pendingEvaluations", "Pending leads"], ["failedEvaluations", "Failed evaluations"]];
  const completed = job?.status === "completed";
  const failed = job?.status === "failed";
  return <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
    <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-start gap-3"><span className="flex size-9 items-center justify-center rounded-xl bg-violet-50 text-violet-700"><Building2 className="size-5" /></span><div><h2 className="font-semibold text-slate-900">Company-fit evaluation</h2><p className="mt-1 text-sm leading-6 text-slate-600">Evaluates retained leads against the active, versioned company prompt and ICP. Only a definitive fit is eligible for Phase 8 title evaluation.</p></div></div>{job ? <span className={`rounded-full px-3 py-1 text-xs font-semibold ${failed ? "bg-rose-50 text-rose-700" : completed ? "bg-emerald-50 text-emerald-700" : "bg-blue-50 text-blue-700"}`}>{job.status}</span> : null}</div>
    {error ? <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p> : null}
      {job?.lastError ? <p role="alert" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{job.lastError}</p> : null}
    {loading ? <div className="mt-4 h-20 animate-pulse rounded-xl bg-slate-100" aria-label="Loading company-fit status" /> : <>
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{items.map(([key, label]) => <article key={key} className="rounded-xl border border-slate-200 p-3"><p className="text-xs font-medium text-slate-500">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-950">{counters[key].toLocaleString()}</p></article>)}</div>
      {running ? <p className="mt-4 flex items-center gap-2 text-sm text-blue-800"><LoaderCircle className="size-4 animate-spin" />Processed {job?.processedRows.toLocaleString()} of {job?.totalRows?.toLocaleString() ?? "…"} retained leads · attempt {(job?.retryCount ?? 0) + 1}</p> : null}
      {completed ? <p className="mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900"><CheckCircle2 className="size-4 shrink-0" />Evaluation results are persisted with the prompt and ICP versions used for each lead.</p> : null}
      {failed ? <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3"><p className="flex items-start gap-2 text-sm text-rose-900"><AlertTriangle className="mt-0.5 size-4 shrink-0" />Committed batches remain saved. Retry resumes at the last checkpoint.</p><button onClick={() => void start()} disabled={starting} className="inline-flex items-center gap-2 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-800 disabled:opacity-50"><RotateCcw className="size-3.5" />Retry company fit</button></div> : null}
      {!job || (job.status === "completed" && !status?.isCurrent) ? <button onClick={() => void start()} disabled={starting || !importCompleted} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"><Building2 className="size-4" />{starting ? "Queueing…" : "Start company-fit evaluation"}</button> : null}
      {!importCompleted ? <p className="mt-3 text-xs text-slate-500">Complete CSV import before starting this stage.</p> : null}
      {completed ? <div className="mt-5"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-slate-900">Recent company-fit outcomes</h3><Link href={`/api/campaigns/${campaignId}/company-fit/results`} className="text-xs font-semibold text-blue-700 hover:text-blue-900">Results API</Link></div><ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">{results.map((result) => <li key={result.lead_id} className="px-4 py-3"><div className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm font-semibold text-slate-800">{result.company_name || `Source row ${result.source_row_number}`}</span><span className={`rounded-full px-2 py-1 text-xs font-semibold ${result.company_fit_status === "fit" ? "bg-emerald-50 text-emerald-800" : result.company_fit_status === "no_fit" ? "bg-slate-100 text-slate-700" : "bg-amber-50 text-amber-800"}`}>{result.company_fit_status.replaceAll("_", " ")}</span></div><p className="mt-1 text-sm text-slate-600">{result.company_fit_reason}</p>{result.company_fit_evidence?.length ? <p className="mt-1 text-xs text-slate-500">Evidence: {result.company_fit_evidence.map((item) => `${item.field}: ${item.value}`).join(" · ")}</p> : null}{result.company_fit_missing_information?.length ? <p className="mt-1 text-xs text-amber-800">Missing: {result.company_fit_missing_information.join(", ")}</p> : null}<p className="mt-1 text-[10px] text-slate-400">{result.provider_name ?? "Provider unavailable"} / {result.model_name ?? "model unavailable"}</p></li>)}{results.length === 0 ? <li className="px-4 py-3 text-sm text-slate-500">No results are available yet.</li> : null}</ul></div> : null}
      {status?.errors.length ? <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4"><h3 className="text-sm font-semibold text-amber-950">Evaluation issues ({status.errors.length})</h3><ul className="mt-2 space-y-2">{status.errors.map((item, index) => <li key={`${item.sourceRowNumber}-${item.errorType}-${index}`} className="text-sm text-amber-900">{item.sourceRowNumber ? `Row ${item.sourceRowNumber}: ` : "Job: "}{item.errorMessage}</li>)}</ul></div> : null}
    </>}
    <p className="mt-4 flex items-center gap-1.5 text-xs text-slate-500"><Clock3 className="size-3.5" />No title-fit, personal-email, domain, or final qualification checks run here.</p>
  </section>;
}
