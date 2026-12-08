"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, LoaderCircle, Play } from "lucide-react";

type ValidationStatus = { job: { id: string; status: string; totalRows: number | null; processedRows: number; currentBatch: number; completedAt: string | null; lastError: string | null } | null; counters: Record<string, number> };
type ResultRow = { lead_id?: string; id?: string; source_row_number: number; original_full_name: string | null; cleaned_full_name: string | null; original_company_name: string | null; cleaned_company_name: string | null; original_email: string | null; normalized_email: string | null; email_domain: string | null; original_company_domain: string | null; normalized_company_domain: string | null; personal_email_check_status: string; personal_email_check_reason: string; domain_match_status: string; domain_match_reason: string; person_name_cleanup_status: string; person_name_cleanup_reason: string; company_name_cleanup_status: string; company_name_cleanup_reason: string; deterministic_validation_status: string; deterministic_validation_reasons: string[] };

const metrics: Array<[string, string]> = [["eligible", "Eligible"], ["passed", "Passed"], ["rejected", "Rejected"], ["needsReview", "Needs review"], ["personalEmailRejections", "Personal email rejections"], ["domainMismatches", "Domain mismatches"], ["unknownDomains", "Unknown domains"], ["personNamesCleaned", "Person names cleaned"], ["invalidNames", "Names needing review"], ["companyNamesCleaned", "Company names cleaned"]];

export function PersistedValidation({ campaignId }: { campaignId: string }) {
  const [data, setData] = useState<ValidationStatus | null>(null);
  const [rows, setRows] = useState<ResultRow[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    fetch(`/api/campaigns/${campaignId}/validation`, { cache: "no-store" }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message || "Validation status could not be loaded.");
      setData(body.data);
      if (body.data.job) {
        const result = await fetch(`/api/campaigns/${campaignId}/validation/results?limit=25`, { cache: "no-store" });
        const resultBody = await result.json();
        if (result.ok) setRows(resultBody.data.rows);
      }
      setError("");
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Validation status could not be loaded."));
  }, [campaignId]);
  useEffect(() => { void load(); }, [load]);
  const jobStatus = data?.job?.status;
  useEffect(() => {
    if (!["queued", "running", "retrying"].includes(jobStatus ?? "")) return;
    const timer = window.setInterval(() => { void load(); }, 2500);
    return () => window.clearInterval(timer);
  }, [jobStatus, load]);
  const start = async () => {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/validation`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message || "Validation could not be queued.");
      await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Validation could not be queued."); }
    finally { setBusy(false); }
  };
  const running = ["queued", "running", "retrying"].includes(jobStatus ?? "");
  const canStart = !data?.job || ["failed", "cancelled"].includes(jobStatus ?? "");
  return <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-violet-700">Deterministic validation</p><h2 className="mt-1 text-lg font-semibold text-slate-950">Lead cleanup and checks</h2><p className="mt-1 text-sm text-slate-600">Only leads with current company-fit and title-fit results of fit enter this stage.</p></div>{canStart ? <button type="button" onClick={start} disabled={busy} className="inline-flex h-9 items-center gap-2 rounded-lg bg-violet-700 px-3.5 text-sm font-semibold text-white hover:bg-violet-800 disabled:opacity-60"><Play className="size-4" />{busy ? "Queueing…" : data?.job?.status === "failed" ? "Retry validation" : "Run validation"}</button> : null}</div>
    {error ? <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800" role="alert">{error}</p> : null}
    {data?.job ? <><div className="mt-4 flex items-center gap-2 text-sm text-slate-700">{running ? <LoaderCircle className="size-4 animate-spin text-violet-700" /> : data.job.status === "completed" ? <CheckCircle2 className="size-4 text-emerald-700" /> : <AlertTriangle className="size-4 text-rose-700" />}<span>Job {data.job.status} · {data.job.processedRows.toLocaleString()} / {(data.job.totalRows ?? 0).toLocaleString()} processed · batch {data.job.currentBatch}</span></div>{data.job.lastError ? <p className="mt-2 text-sm text-rose-700">{data.job.lastError}</p> : null}</> : null}
    <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{metrics.map(([key, label]) => <article key={key} className="rounded-xl border border-slate-200 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-950">{(data?.counters[key] ?? 0).toLocaleString()}</p></article>)}</div>
    {rows.length ? <div className="mt-6"><h3 className="font-semibold text-slate-900">Validation results</h3><div className="mt-3 space-y-3">{rows.map((row) => <article key={row.lead_id ?? row.id ?? row.source_row_number} className="rounded-xl border border-slate-200 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium text-slate-900">Row {row.source_row_number}: {row.original_full_name ?? "Unnamed lead"}</p><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{row.deterministic_validation_status}</span></div><dl className="mt-3 grid gap-2 text-sm sm:grid-cols-2"><div><dt className="text-xs text-slate-500">Person name</dt><dd className="text-slate-800">{row.original_full_name ?? "—"} → {row.cleaned_full_name ?? "Needs review"}</dd></div><div><dt className="text-xs text-slate-500">Company</dt><dd className="text-slate-800">{row.original_company_name ?? "—"} → {row.cleaned_company_name ?? "Needs review"}</dd></div><div><dt className="text-xs text-slate-500">Email</dt><dd className="text-slate-800">{row.original_email ?? "—"} → {row.normalized_email ?? "Needs review"} ({row.email_domain ?? "unknown domain"}) · {row.personal_email_check_status}: {row.personal_email_check_reason}</dd></div><div><dt className="text-xs text-slate-500">Company domain check</dt><dd className="text-slate-800">{row.original_company_domain ?? "Unknown"} → {row.normalized_company_domain ?? "Unknown"} · {row.domain_match_status}: {row.domain_match_reason}</dd></div></dl>{row.deterministic_validation_reasons?.length ? <ul className="mt-3 list-inside list-disc text-sm text-amber-800">{row.deterministic_validation_reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul> : null}</article>)}</div></div> : null}
  </section>;
}
