"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, FileText, LayoutDashboard, ListFilter, Workflow } from "lucide-react";
import type { CampaignSummary } from "@/lib/mock/demo-data";
import { DemoBanner } from "@/components/ui/demo-banner";
import { StatusBadge } from "@/components/ui/status-badge";

const tabs = [
  { href: "", label: "Overview", icon: LayoutDashboard },
  { href: "/prompts", label: "Prompts", icon: FileText },
  { href: "/files", label: "Files", icon: ListFilter },
  { href: "/leads", label: "Leads", icon: Workflow },
];

export function DetailHeader({ campaign, campaignId, isDemo = false }: { campaign?: CampaignSummary; campaignId: string; isDemo?: boolean }) {
  const pathname = usePathname();
  return <>
    <div className="mb-6">
      <Link href="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-blue-700"><ArrowLeft aria-hidden="true" className="size-4" />All campaigns</Link>
      <div className="mt-4 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <h1 className="text-xl font-semibold tracking-tight text-slate-950 sm:text-2xl">{campaign?.name ?? "Campaign detail"}</h1>
        {campaign ? <StatusBadge status={campaign.status} /> : <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">Not connected</span>}
      </div>
    </div>
    {isDemo ? <div className="mb-5"><DemoBanner>All values in this campaign are illustrative development data, not saved or processed records.</DemoBanner></div> : null}
    <nav aria-label="Campaign sections" className="mb-7 flex overflow-x-auto border-b border-slate-200">
      {tabs.map(({ href, label, icon: Icon }) => {
        const target = `/campaigns/${campaignId}${href}`;
        const active = pathname === target;
        return <Link key={label} href={target} className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-3 text-sm font-medium first:pl-1 ${active ? "border-blue-700 text-blue-800" : "border-transparent text-slate-500 hover:text-slate-800"}`} aria-current={active ? "page" : undefined}>
        <Icon aria-hidden="true" className="size-4" />{label}
      </Link>;
      })}
      <Link href={`/campaigns/${campaignId}/processing`} className="ml-auto inline-flex shrink-0 items-center gap-2 self-center rounded-lg px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-50"><Workflow aria-hidden="true" className="size-4" />Processing</Link>
    </nav>
  </>;
}
