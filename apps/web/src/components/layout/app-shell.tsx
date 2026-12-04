"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, Menu, Settings2, Sparkles, X } from "lucide-react";

const links = [
  { href: "/", label: "Campaigns", icon: LayoutGrid },
  { href: "/settings", label: "Settings", icon: Settings2 },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const sideNav = (
    <>
      <div className="flex h-[72px] items-center gap-3 border-b border-slate-200 px-6">
        <span className="flex size-8 items-center justify-center rounded-lg bg-blue-700 text-white"><Sparkles aria-hidden="true" className="size-4" /></span>
        <span className="text-[19px] font-bold tracking-tight text-slate-950">roister</span>
      </div>
      <nav aria-label="Main navigation" className="space-y-1 px-3 py-5">
        {links.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" || pathname.startsWith("/campaigns") : pathname.startsWith(href);
          return (
            <Link key={href} href={href} onClick={() => setMobileOpen(false)} aria-current={active ? "page" : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${active ? "bg-blue-50 text-blue-800" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}>
              <Icon aria-hidden="true" className="size-[18px]" />{label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto p-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <p className="text-xs font-semibold text-slate-800">Workspace</p>
          <p className="mt-1 text-xs text-slate-500">Campaigns are not connected to a backend yet.</p>
        </div>
      </div>
    </>
  );

  return (
    <div className="min-h-screen lg:flex">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[248px] flex-col border-r border-slate-200 bg-white lg:flex">{sideNav}</aside>
      <div className="min-w-0 flex-1 lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-[64px] items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-7 lg:px-9">
          <div className="flex items-center gap-3">
            <button className="inline-flex size-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 lg:hidden" aria-label={mobileOpen ? "Close navigation" : "Open navigation"} aria-expanded={mobileOpen} onClick={() => setMobileOpen((open) => !open)}>
              {mobileOpen ? <X className="size-5" /> : <Menu className="size-5" />}
            </button>
            <span className="text-sm text-slate-500">Workspace <span className="mx-1.5 text-slate-300">/</span> <span className="font-medium text-slate-800">{pathname.startsWith("/campaigns") ? "Campaigns" : pathname === "/settings" ? "Settings" : "Campaigns"}</span></span>
          </div>
          <div className="hidden items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-600 sm:flex">
            <span className="size-2 rounded-full bg-amber-500" /> Backend not connected
          </div>
        </header>
        {mobileOpen ? <div className="fixed inset-0 z-40 bg-slate-950/30 lg:hidden" onClick={() => setMobileOpen(false)}>
          <aside className="flex h-full w-[280px] flex-col border-r border-slate-200 bg-white shadow-xl" onClick={(event) => event.stopPropagation()}>{sideNav}</aside>
        </div> : null}
        <main className="mx-auto min-h-[calc(100vh-64px)] w-full max-w-[1440px] px-4 py-7 sm:px-7 sm:py-9 lg:px-10 lg:py-10">{children}</main>
      </div>
    </div>
  );
}
