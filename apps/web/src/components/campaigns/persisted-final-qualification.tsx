"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, LoaderCircle, Play, RotateCcw } from "lucide-react";

type Data = { prerequisitesComplete: boolean; job: { id: string; status: string; totalRows: number | null; processedRows: number; currentBatch: number; retryCount: number; completedAt: string | null; lastError: string | null } | null; counters: { totalEvaluated: number; qualified: number; notQualified: number; needsReview: number; pending: number; failed: number } };
const metrics: Array<[keyof Data["counters"], string]> = [["totalEvaluated", "Evaluated leads"], ["qualified", "Qualified"], ["notQualified", "Not qualified"], ["needsReview", "Needs review"], ["pending", "Pending"], ["failed", "Failed job attempts"]];

export function PersistedFinalQualification({ campaignId }: { campaignId: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    fetch(`/api/campaigns/${campaignId}/final-qualification`, { cache: "no-store" }).then(async (response) => {
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message || "Final qualification status could not be loaded.");
      setData(body.data); setError("");
    }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Final qualification status could not be loaded."));
  }, [campaignId]);
  useEffect(() => { void load(); }, [load]);
  const running = ["queued", "running", "retrying"].includes(data?.job?.status ?? "");
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => { void load(); }, 2500);
    return () => window.clearInterval(timer);
  }, [running, load]);
  const start = async () => {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/final-qualification`, { method: "POST" });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error?.message || "Final qualification could not be queued.");
      load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Final qualification could not be queued."); }
    finally { setBusy(false); }
  };
  const canStart = data?.prerequisitesComplete && (!data.job || ["failed", "cancelled"].includes(data.job.status));
  return <section className="mt-6 rounded-2xl border border-emerald-200 bg-white p-5 shadow-sm sm:p-7">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Final qualification</p><h2 className="mt-1 text-lg font-semibold text-slate-950">Current stage results only</h2><p className="mt-1 text-sm text-slate-600">A lead qualifies only when current company fit, title fit, and deterministic validation all pass.</p></div>{canStart ? <button type="button" onClick={start} disabled={busy} className="inline-flex h-9 items-center gap-2 rounded-lg bg-emerald-700 px-3.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60">{data?.job?.status === "failed" ? <RotateCcw className="size-4" /> : <Play className="size-4" />}{busy ? "Queueing…" : data?.job?.status === "failed" ? "Retry qualification" : "Run final qualification"}</button> : null}</div>
    {error ? <p role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error}</p> : null}
    {!data?.prerequisitesComplete && !data?.job ? <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Complete current company fit, title fit, and deterministic validation to enable this stage.</p> : null}
    {data?.job ? <div className="mt-4 flex items-center gap-2 text-sm text-slate-700">{running ? <LoaderCircle className="size-4 animate-spin text-emerald-700" /> : data.job.status === "completed" ? <CheckCircle2 className="size-4 text-emerald-700" /> : null}<span>Job {data.job.status} · {data.job.processedRows.toLocaleString()} / {(data.job.totalRows ?? 0).toLocaleString()} leads · batch {data.job.currentBatch}</span></div> : null}
    {data?.job?.lastError ? <p className="mt-2 text-sm text-rose-700">{data.job.lastError}</p> : null}
    <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{metrics.map(([key, label]) => <article key={key} className="rounded-xl border border-slate-200 p-3"><p className="text-xs text-slate-500">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums text-slate-950">{(data?.counters[key] ?? 0).toLocaleString()}</p></article>)}</div>
    {data?.job?.status === "completed" ? <Link href={`/campaigns/${campaignId}/leads`} className="mt-4 inline-flex text-sm font-semibold text-emerald-800 hover:underline">Review final results and export →</Link> : null}
  </section>;
}
