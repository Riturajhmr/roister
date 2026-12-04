"use client";

import { useRef, useState, type DragEvent, type ChangeEvent } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, FileSpreadsheet, FileText, Info, Trash2, UploadCloud } from "lucide-react";
import { campaignApi } from "@/lib/api/client";
import { PageHeading } from "@/components/ui/page-heading";

type FileKind = "csv" | "pdf";
type PickedFiles = { csv?: File; pdf?: File };
type FileErrors = Partial<Record<FileKind, string>>;

const maxBytes: Record<FileKind, number> = { csv: 50 * 1024 * 1024, pdf: 20 * 1024 * 1024 };
const formatBytes = (size: number) => size < 1024 * 1024 ? `${Math.max(1, Math.round(size / 1024))} KB` : `${(size / 1024 / 1024).toFixed(1)} MB`;

function validateFile(kind: FileKind, file: File) {
  const extension = file.name.split(".").pop()?.toLowerCase();
  const isExpectedType = kind === "csv" ? extension === "csv" : extension === "pdf";
  const isExpectedMime = !file.type || (kind === "csv" ? ["text/csv", "application/vnd.ms-excel", "application/csv"].includes(file.type) : file.type === "application/pdf");
  if (!isExpectedType || !isExpectedMime) return `Choose a ${kind.toUpperCase()} file.`;
  if (file.size === 0) return "This file is empty.";
  if (file.size > maxBytes[kind]) return `File is larger than the ${kind === "csv" ? "50 MB CSV" : "20 MB PDF"} form limit.`;
  return "";
}

function UploadField({ kind, title, hint, file, error, onPick, onRemove }: {
  kind: FileKind; title: string; hint: string; file?: File; error?: string;
  onPick: (file: File) => void; onRemove: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const Icon = kind === "csv" ? FileSpreadsheet : FileText;
  const accept = kind === "csv" ? ".csv,text/csv" : ".pdf,application/pdf";
  const handleFile = (picked?: File) => { if (picked) onPick(picked); };
  const onChange = (event: ChangeEvent<HTMLInputElement>) => handleFile(event.target.files?.[0]);
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault(); setDragOver(false); handleFile(event.dataTransfer.files[0]);
  };

  return (
    <div>
      <label className="mb-2 block text-sm font-semibold text-slate-800">{title}<span className="ml-1 text-rose-600">*</span></label>
      <input ref={inputRef} type="file" accept={accept} onChange={onChange} className="sr-only" aria-label={title} />
      {file ? <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white text-emerald-700"><Icon className="size-5" /></span>
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-slate-900">{file.name}</p><p className="mt-1 text-xs text-slate-500">{formatBytes(file.size)} · Selected in this browser</p></div>
        <button type="button" onClick={onRemove} aria-label={`Remove ${file.name}`} className="flex size-9 items-center justify-center rounded-lg text-slate-500 hover:bg-white hover:text-rose-700"><Trash2 className="size-4" /></button>
      </div> : <div
        onDragEnter={(event) => { event.preventDefault(); setDragOver(true); }}
        onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
        onDragLeave={(event) => { event.preventDefault(); setDragOver(false); }}
        onDrop={onDrop}
        className={`rounded-xl border border-dashed px-4 py-7 text-center transition-colors ${dragOver ? "border-blue-500 bg-blue-50" : error ? "border-rose-300 bg-rose-50/40" : "border-slate-300 bg-slate-50/70 hover:border-blue-400 hover:bg-blue-50/40"}`}
      >
        <span className="mx-auto flex size-10 items-center justify-center rounded-xl bg-white text-blue-700 shadow-sm"><UploadCloud className="size-5" /></span>
        <p className="mt-3 text-sm font-medium text-slate-800">Drop your {kind.toUpperCase()} here or <button type="button" onClick={() => inputRef.current?.click()} className="font-semibold text-blue-700 underline-offset-2 hover:underline">browse files</button></p>
        <p className="mt-1.5 text-xs text-slate-500">{hint}</p>
      </div>}
      {error ? <p role="alert" className="mt-2 flex items-center gap-1.5 text-xs font-medium text-rose-700"><AlertCircle className="size-3.5" />{error}</p> : null}
    </div>
  );
}

export function CreateCampaignForm() {
  const [name, setName] = useState("");
  const [files, setFiles] = useState<PickedFiles>({});
  const [errors, setErrors] = useState<FileErrors & { name?: string }>({});
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);

  const pick = (kind: FileKind, file: File) => {
    const error = validateFile(kind, file);
    setErrors((current) => ({ ...current, [kind]: error || undefined }));
    setNotice("");
    if (!error) setFiles((current) => ({ ...current, [kind]: file }));
  };
  const remove = (kind: FileKind) => {
    setFiles((current) => ({ ...current, [kind]: undefined }));
    setErrors((current) => ({ ...current, [kind]: undefined }));
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    if (!name.trim()) nextErrors.name = "Enter a campaign name.";
    if (name.trim().length > 120) nextErrors.name = "Campaign names must be 120 characters or fewer.";
    if (!files.csv) nextErrors.csv = "Choose a leads CSV file.";
    if (!files.pdf) nextErrors.pdf = "Choose an ICP PDF file.";
    setErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean) || !files.csv || !files.pdf) return;

    setPending(true);
    try {
      await campaignApi.createCampaign({ name: name.trim(), csv: files.csv, icpPdf: files.pdf });
    } catch {
      setNotice("Campaign creation is not connected yet. Your selected files remain in this browser and have not been uploaded or saved.");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeading eyebrow="Campaign setup" title="Create a campaign" description="Name a campaign and select the lead list and ICP document you want to prepare." />
      <form onSubmit={handleSubmit} noValidate className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="space-y-7 p-5 sm:p-8">
          <div>
            <label htmlFor="campaign-name" className="mb-2 block text-sm font-semibold text-slate-800">Campaign name<span className="ml-1 text-rose-600">*</span></label>
            <input id="campaign-name" value={name} onChange={(event) => { setName(event.target.value); setErrors((current) => ({ ...current, name: undefined })); }} maxLength={140} placeholder="e.g. Q1 SaaS outbound" className={`h-11 w-full rounded-lg border bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 ${errors.name ? "border-rose-400" : "border-slate-300"}`} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? "campaign-name-error" : undefined} />
            {errors.name ? <p id="campaign-name-error" role="alert" className="mt-2 text-xs font-medium text-rose-700">{errors.name}</p> : <p className="mt-1.5 text-xs text-slate-500">Use a name your team will recognize. Up to 120 characters.</p>}
          </div>
          <UploadField kind="csv" title="Leads CSV" hint="CSV file · 50 MB form limit · designed for lists up to approximately 30,000 rows" file={files.csv} error={errors.csv} onPick={(file) => pick("csv", file)} onRemove={() => remove("csv")} />
          <UploadField kind="pdf" title="ICP document" hint="PDF file · 20 MB form limit" file={files.pdf} error={errors.pdf} onPick={(file) => pick("pdf", file)} onRemove={() => remove("pdf")} />
          <div className="flex items-start gap-2.5 rounded-xl bg-blue-50 px-4 py-3 text-xs leading-5 text-blue-950"><Info className="mt-0.5 size-4 shrink-0 text-blue-700" /><p>Files are only selected locally. This form does not upload them or create a saved campaign; backend integration is still pending.</p></div>
          {notice ? <div role="status" className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-5 text-amber-950"><CheckCircle2 className="mt-0.5 size-4 shrink-0" />{notice}</div> : null}
        </div>
        <div className="flex flex-col-reverse gap-3 border-t border-slate-200 bg-slate-50/60 px-5 py-4 sm:flex-row sm:justify-end sm:px-8">
          <Link href="/" className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">Cancel</Link>
          <button type="submit" disabled={pending} className="inline-flex h-10 items-center justify-center rounded-lg bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60">{pending ? "Checking…" : "Create campaign"}</button>
        </div>
      </form>
    </div>
  );
}
