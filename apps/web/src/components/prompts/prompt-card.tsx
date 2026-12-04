"use client";

import { useState } from "react";
import { Check, Clipboard, Pencil, RotateCcw, Save } from "lucide-react";

export function PromptCard({ title, fitStage, version, example }: { title: string; fitStage: string; version: number; example: string }) {
  const [value, setValue] = useState(example);
  const [editing, setEditing] = useState(false);
  const [message, setMessage] = useState("");

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Example copied to clipboard.");
    } catch {
      setMessage("Clipboard access is unavailable in this browser.");
    }
  };
  const save = () => { setEditing(false); setMessage("This example edit is temporary and has not been saved to a campaign."); };
  const reset = () => { setValue(example); setEditing(false); setMessage("Example text restored."); };

  return <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
      <div><h2 className="font-semibold text-slate-900">{title}</h2><div className="mt-1.5 flex items-center gap-2 text-xs text-slate-500"><span className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-600">{fitStage}</span><span>Example version {version}</span></div></div>
      <div className="flex items-center gap-2">
        <button type="button" onClick={copy} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Clipboard className="size-3.5" />Copy</button>
        {!editing ? <button type="button" onClick={() => { setEditing(true); setMessage(""); }} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"><Pencil className="size-3.5" />Edit</button> : <><button type="button" onClick={reset} className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"><RotateCcw className="size-3.5" />Reset</button><button type="button" onClick={save} className="inline-flex h-9 items-center gap-2 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800"><Save className="size-3.5" />Save draft</button></>}
      </div>
    </div>
    <div className="p-5 sm:p-6">
      {editing ? <textarea value={value} onChange={(event) => setValue(event.target.value)} rows={6} aria-label={`${title} example text`} className="w-full resize-y rounded-xl border border-slate-300 bg-white p-4 font-mono text-sm leading-6 text-slate-800" /> : <pre className="whitespace-pre-wrap rounded-xl bg-slate-50 p-4 font-mono text-[13px] leading-6 text-slate-700">{value}</pre>}
      <p className="mt-3 text-xs leading-5 text-slate-500">This is example placeholder text. ICP extraction and prompt generation are not connected. Draft edits stay in this page and are not versioned or persisted.</p>
      {message ? <p role="status" className="mt-3 flex items-center gap-1.5 text-xs font-medium text-slate-600"><Check className="size-3.5 text-emerald-700" />{message}</p> : null}
    </div>
  </article>;
}
