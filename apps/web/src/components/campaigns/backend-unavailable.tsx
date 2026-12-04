import Link from "next/link";
import { Database, ArrowLeft } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";

export function BackendUnavailable() {
  return <EmptyState title="Campaign data is not connected" description="This campaign view needs the campaign API. No sample records are shown here because demo data is available only for the clearly marked development campaign." icon={<Database aria-hidden="true" className="size-5" />} action={<Link href="/" className="inline-flex h-9 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"><ArrowLeft className="size-4" />Back to campaigns</Link>} />;
}
