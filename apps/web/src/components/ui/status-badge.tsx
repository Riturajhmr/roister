import type { CampaignStatus } from "@roister/shared";
import { Check, CircleDashed, CircleX, LoaderCircle, Pause, Upload } from "lucide-react";

const styles: Record<CampaignStatus, string> = {
  draft: "bg-slate-100 text-slate-700",
  uploading: "bg-blue-50 text-blue-700",
  ready: "bg-cyan-50 text-cyan-800",
  queued: "bg-violet-50 text-violet-800",
  processing: "bg-blue-50 text-blue-700",
  completed: "bg-emerald-50 text-emerald-800",
  failed: "bg-rose-50 text-rose-700",
  paused: "bg-amber-50 text-amber-800",
};

const iconByStatus: Record<CampaignStatus, typeof Check> = {
  draft: CircleDashed,
  uploading: Upload,
  ready: Check,
  queued: CircleDashed,
  processing: LoaderCircle,
  completed: Check,
  failed: CircleX,
  paused: Pause,
};

export function StatusBadge({ status }: { status: CampaignStatus }) {
  const Icon = iconByStatus[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${styles[status]}`}>
      <Icon aria-hidden="true" className={`size-3.5 ${status === "processing" ? "animate-spin" : ""}`} />
      {status}
    </span>
  );
}

export function FitBadge({ value }: { value: "fit" | "no_fit" | "—" }) {
  if (value === "—") return <span className="text-sm text-slate-400">—</span>;
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${value === "fit" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-700"}`}>{value === "fit" ? "Fit" : "No fit"}</span>;
}

export function FinalStatusBadge({ status }: { status: "qualified" | "rejected" }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${status === "qualified" ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}>{status}</span>;
}
