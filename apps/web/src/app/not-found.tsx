import Link from "next/link";
import { CircleHelp } from "lucide-react";

export default function NotFound() {
  return <div className="mx-auto flex min-h-[55vh] max-w-lg flex-col items-center justify-center text-center">
    <span className="flex size-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-600"><CircleHelp className="size-6" /></span>
    <h1 className="mt-5 text-xl font-semibold text-slate-950">Page not found</h1>
    <p className="mt-2 text-sm leading-6 text-slate-600">That campaign or page is not available.</p>
    <Link href="/" className="mt-5 inline-flex h-9 items-center rounded-lg bg-blue-700 px-3.5 text-sm font-semibold text-white hover:bg-blue-800">Back to campaigns</Link>
  </div>;
}
