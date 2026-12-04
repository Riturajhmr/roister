"use client";

import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <div className="mx-auto flex min-h-[55vh] max-w-lg flex-col items-center justify-center text-center">
    <span className="flex size-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-700"><AlertTriangle className="size-6" /></span>
    <h1 className="mt-5 text-xl font-semibold text-slate-950">This page could not load</h1>
    <p className="mt-2 text-sm leading-6 text-slate-600">An unexpected error interrupted the page. Try again, or return to campaigns.</p>
    <div className="mt-5 flex gap-2"><button type="button" onClick={reset} className="inline-flex h-9 items-center gap-2 rounded-lg bg-blue-700 px-3.5 text-sm font-semibold text-white hover:bg-blue-800"><RotateCcw className="size-4" />Try again</button><Link href="/" className="inline-flex h-9 items-center rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50">Campaigns</Link></div>
  </div>;
}
