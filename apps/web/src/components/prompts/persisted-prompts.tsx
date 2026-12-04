"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, Clock3, Save } from "lucide-react";

type Prompt = { id: string; fitStage: "company_fit" | "title_fit"; versionNumber: number; promptText: string; isActive: boolean; createdAt: string; providerName: string | null; modelName: string | null };
type Criterion = { text: string; status: "explicit" | "interpretation" | "missing" | "ambiguous"; evidence: string | null; pageReferences: number[]; confidence: number };
type Segment = { name: string; detailsAvailable: boolean; [key: string]: unknown };
type Profile = { extractionStatus: string; extractionError: string | null; criteria: { icpName?: Criterion | null; segments?: Segment[]; missingOrAmbiguous?: Criterion[] } | null; metadata: Record<string, unknown>; providerName: string | null; modelName: string | null };
const labels: Record<string, string> = { industries: "Industries", subIndustries: "Sub-industries", employeeRanges: "Employee ranges", countriesAndRegions: "Countries and regions", companyCharacteristics: "Company characteristics", primaryBuyerTitles: "Primary buyer titles", secondaryBuyerTitles: "Secondary buyer titles", painPoints: "Pain points", positiveSignals: "Positive signals", negativeSignals: "Negative signals", disqualifyingConditions: "Disqualifying conditions", explicitExclusions: "Explicit exclusions", missingOrAmbiguous: "Missing or ambiguous" };
const isCriterion = (value: unknown): value is Criterion => Boolean(value && typeof value === "object" && "status" in value && "text" in value);

function CriteriaList({ title, values }: { title: string; values: Criterion[] }) {
  if (!values.length) return null;
  return <div><h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h4><ul className="mt-2 space-y-2">{values.map((criterion, index) => <li key={`${criterion.text}-${index}`} className="rounded-lg bg-slate-50 p-3"><p className="text-sm text-slate-800">{criterion.text}<span className="ml-2 rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-500">{criterion.status}</span></p>{criterion.evidence ? <p className="mt-1 text-xs text-slate-500">Source: “{criterion.evidence}” · page {criterion.pageReferences.join(", ") || "not identified"} · confidence {Math.round(criterion.confidence * 100)}%</p> : <p className="mt-1 text-xs text-amber-700">No source evidence identified.</p>}</li>)}</ul></div>;
}

function PromptEditor({ stage, prompts, campaignId, refresh, setMessage }: { stage: "company_fit" | "title_fit"; prompts: Prompt[]; campaignId: string; refresh: () => Promise<void>; setMessage: (message: string) => void }) {
  const history = useMemo(() => prompts.filter((prompt) => prompt.fitStage === stage), [prompts, stage]);
  const active = history.find((prompt) => prompt.isActive);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ id: string; text: string } | null>(null);
  const editing = Boolean(active && editingId === active.id);
  const text = active && draft?.id === active.id ? draft.text : active?.promptText ?? "";
  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!text.trim()) { setMessage("Prompt text cannot be empty."); return; }
    setSaving(true);
    try { const response = await fetch(`/api/campaigns/${campaignId}/prompts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ fitStage: stage, promptText: text }) }); const body = await response.json(); if (!response.ok) throw new Error(body?.error?.message || "Prompt version could not be saved."); setEditingId(null); await refresh(); setMessage("Saved a new active prompt version."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Prompt version could not be saved."); }
    finally { setSaving(false); }
  };
  const activate = async (id: string) => {
    setSaving(true);
    try { const response = await fetch(`/api/campaigns/${campaignId}/prompts/${id}/activate`, { method: "POST" }); const body = await response.json(); if (!response.ok) throw new Error(body?.error?.message || "Prompt version could not be activated."); await refresh(); setMessage("Activated the selected prompt version."); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Prompt version could not be activated."); }
    finally { setSaving(false); }
  };
  return <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4"><div><h3 className="font-semibold text-slate-900">{stage === "company_fit" ? "Company-fit prompt" : "Title-fit prompt"}</h3><p className="mt-1 text-xs text-slate-500">{active ? `Active version ${active.versionNumber}` : "No generated prompt available"}{active?.modelName ? ` · ${active.providerName} / ${active.modelName}` : ""}</p></div><div className="flex gap-2">{active && !editing ? <button onClick={() => { setDraft({ id: active.id, text: active.promptText }); setEditingId(active.id); }} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700">Edit</button> : null}{editing ? <button disabled={saving} onClick={() => void save()} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"><Save className="size-3.5" />Save new version</button> : null}</div></header>
    <div className="p-5">{active ? editing ? <textarea aria-label={`${stage} prompt`} value={text} onChange={(event) => setDraft({ id: active.id, text: event.target.value })} rows={14} className="w-full resize-y rounded-xl border border-slate-300 p-4 font-mono text-xs leading-5 text-slate-800" /> : <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 p-4 font-mono text-xs leading-5 text-slate-700">{active.promptText}</pre> : <p className="text-sm text-slate-500">Prompt will appear after successful structured ICP extraction.</p>}
      {history.length > 0 ? <details className="mt-4"><summary className="cursor-pointer text-sm font-semibold text-slate-700">Version history ({history.length})</summary><ul className="mt-3 space-y-2">{history.map((version) => <li key={version.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2"><div className="flex items-center gap-2 text-sm text-slate-700"><span>Version {version.versionNumber}</span>{version.isActive ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800"><CheckCircle2 className="size-3" />Active</span> : null}<span className="text-xs text-slate-400">{new Date(version.createdAt).toLocaleString()}</span></div>{!version.isActive ? <button disabled={saving} onClick={() => void activate(version.id)} className="text-xs font-semibold text-blue-700 disabled:opacity-50">Activate</button> : null}</li>)}</ul></details> : null}
    </div>
  </article>;
}

export function PersistedPrompts({ campaignId }: { campaignId: string }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [job, setJob] = useState<{ status: string; lastError: string | null } | null>(null);
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const refresh = useCallback(async () => {
    const [icpResponse, promptResponse] = await Promise.all([fetch(`/api/campaigns/${campaignId}/icp`, { cache: "no-store" }), fetch(`/api/campaigns/${campaignId}/prompts`, { cache: "no-store" })]);
    const [icpBody, promptBody] = await Promise.all([icpResponse.json(), promptResponse.json()]);
    if (!icpResponse.ok || !promptResponse.ok) throw new Error(icpBody?.error?.message || promptBody?.error?.message || "Campaign ICP data could not be loaded.");
    setProfile(icpBody.data.profile); setJob(icpBody.data.job); setPrompts(promptBody.data as Prompt[]);
  }, [campaignId]);
  useEffect(() => { const timer = setTimeout(() => { void refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Campaign ICP data could not be loaded.")).finally(() => setLoading(false)); }, 0); return () => clearTimeout(timer); }, [refresh]);
  useEffect(() => { if (!job || !["queued", "running", "retrying"].includes(job.status)) return; const timer = setInterval(() => void refresh().catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Refresh failed.")), 2500); return () => clearInterval(timer); }, [job, refresh]);
  const criteria = profile?.criteria;
  return <div className="space-y-6">
    {error ? <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">{error} <button onClick={() => void refresh()} className="ml-2 font-semibold underline">Retry</button></div> : null}
    {message ? <p role="status" className="rounded-xl bg-blue-50 p-3 text-sm text-blue-900">{message}</p> : null}
    {loading ? <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Loading extracted ICP and prompt versions…</div> : <>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-lg font-semibold text-slate-900">Extracted ICP</h2><p className="mt-1 text-xs text-slate-500">{profile?.providerName ? `Extracted with ${profile.providerName} / ${profile.modelName}` : "No extraction model metadata"}</p></div><span className={`rounded-full px-3 py-1 text-xs font-semibold ${profile?.extractionStatus === "completed" ? "bg-emerald-50 text-emerald-800" : profile?.extractionStatus === "needs_review" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-700"}`}>{profile?.extractionStatus ?? (job?.status === "running" || job?.status === "queued" ? "processing" : "not started")}</span></div>
        {job && ["queued", "running", "retrying"].includes(job.status) ? <p className="mt-3 flex items-center gap-2 text-sm text-blue-800"><Clock3 className="size-4" />Extraction {job.status}…</p> : null}
        {profile?.metadata?.pageCount ? <p className="mt-2 text-xs text-slate-500">{String(profile.metadata.pageCount)} pages · OCR {profile.metadata.ocrUsed ? "used" : "not needed"} · {String(profile.metadata.characterCount ?? 0)} extracted characters</p> : null}
        {profile?.extractionError || job?.lastError ? <p role="alert" className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{profile?.extractionError || job?.lastError}</p> : null}
        {!criteria ? <p className="mt-4 text-sm text-slate-600">Upload an ICP PDF from the Files tab and start extraction. Scanned PDFs require an OCR provider; without one, the document is marked for review.</p> : <>
          {criteria.icpName ? <p className="mt-4 text-sm text-slate-800"><span className="font-semibold">ICP name:</span> {criteria.icpName.text} <span className="text-xs text-slate-500">({criteria.icpName.status}{criteria.icpName.pageReferences?.length ? ` · page ${criteria.icpName.pageReferences.join(", ")}` : ""})</span></p> : null}
          <div className="mt-4 space-y-4">{(criteria.segments ?? []).map((segment, index) => <article key={`${segment.name}-${index}`} className="rounded-xl border border-slate-200 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-slate-900">{segment.name}</h3><span className={`rounded-full px-2 py-1 text-[10px] font-semibold ${segment.detailsAvailable ? "bg-blue-50 text-blue-800" : "bg-amber-50 text-amber-800"}`}>{segment.detailsAvailable ? "Detailed criteria found" : "Detailed criteria unavailable"}</span></div><div className="mt-4 space-y-4">{Object.entries(segment).filter(([key, value]) => key !== "name" && key !== "detailsAvailable" && Array.isArray(value)).map(([key, value]) => <CriteriaList key={key} title={labels[key] ?? key} values={(value as unknown[]).filter(isCriterion)} />)}</div></article>)}</div>
          <div className="mt-4"><CriteriaList title="ICP-level missing or ambiguous information" values={(criteria.missingOrAmbiguous ?? []).filter(isCriterion)} /></div>
        </>}
      </section>
      <div className="space-y-5"><PromptEditor stage="company_fit" prompts={prompts} campaignId={campaignId} refresh={refresh} setMessage={setMessage} /><PromptEditor stage="title_fit" prompts={prompts} campaignId={campaignId} refresh={refresh} setMessage={setMessage} /></div>
    </>}
  </div>;
}
