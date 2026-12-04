import { FlaskConical } from "lucide-react";

export function DemoBanner({ children = "Illustrative sample only. This is not saved campaign data or a real qualification result." }: { children?: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="note">
      <FlaskConical aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span><strong className="font-semibold">DEMO DATA</strong><span className="mx-2 text-amber-500">·</span>{children}</span>
    </div>
  );
}
