export default function Loading() {
  return <div aria-busy="true" className="space-y-5">
    <div className="h-4 w-28 animate-pulse rounded bg-slate-200" />
    <div className="h-8 w-56 animate-pulse rounded bg-slate-200" />
    <div className="h-4 w-80 max-w-full animate-pulse rounded bg-slate-200" />
    <div className="mt-8 h-64 animate-pulse rounded-2xl border border-slate-200 bg-white" />
    <span className="sr-only">Loading campaign information…</span>
  </div>;
}
