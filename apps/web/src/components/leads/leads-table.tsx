"use client";

import { useMemo, useState, type ChangeEvent } from "react";
import { ChevronLeft, ChevronRight, Download, SlidersHorizontal } from "lucide-react";
import type { DemoLead } from "@/lib/mock/demo-data";
import { EmptyState } from "@/components/ui/empty-state";
import { FinalStatusBadge, FitBadge } from "@/components/ui/status-badge";

function csvValue(value: string) { return `"${value.replaceAll('"', '""')}"`; }

export function LeadsTable({ leads }: { leads: DemoLead[] }) {
  const [companyFit, setCompanyFit] = useState("all");
  const [titleFit, setTitleFit] = useState("all");
  const [finalStatus, setFinalStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [exportMessage, setExportMessage] = useState("");
  const pageSize = 2;

  const filtered = useMemo(() => leads.filter((lead) =>
    (companyFit === "all" || lead.companyFit === companyFit) &&
    (titleFit === "all" || lead.titleFit === titleFit) &&
    (finalStatus === "all" || lead.finalStatus === finalStatus)), [leads, companyFit, titleFit, finalStatus]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const updateFilter = (setter: (value: string) => void) => (event: ChangeEvent<HTMLSelectElement>) => { setter(event.target.value); setPage(1); setSelected(new Set()); };
  const toggle = (id: string) => setSelected((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const toggleVisible = () => setSelected((current) => {
    const next = new Set(current);
    const allVisibleSelected = visible.length > 0 && visible.every((lead) => next.has(lead.id));
    visible.forEach((lead) => allVisibleSelected ? next.delete(lead.id) : next.add(lead.id));
    return next;
  });

  const exportCsv = () => {
    const selectedQualified = leads.filter((lead) => selected.has(lead.id) && lead.finalStatus === "qualified");
    if (selected.size > 0 && selectedQualified.length === 0) {
      setExportMessage("No selected rows are qualified, so no file was created.");
      return;
    }
    const records = selected.size > 0 ? selectedQualified : leads.filter((lead) => lead.finalStatus === "qualified");
    const header = ["Email", "First Name", "Company", "Company Fit", "Title Fit", "Final Status"];
    const lines = [header, ...records.map((lead) => [lead.email, lead.firstName, lead.company, lead.companyFit, lead.titleFit, lead.finalStatus])].map((row) => row.map(csvValue).join(","));
    const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const anchor = document.createElement("a"); anchor.href = href; anchor.download = "roister-demo-qualified-leads.csv"; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(href), 1000);
    setExportMessage(`${records.length} qualified demo row${records.length === 1 ? "" : "s"} exported.`);
  };

  return <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-col gap-4 border-b border-slate-200 p-4 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-semibold text-slate-900">Lead results</h2><p className="mt-1 text-xs text-slate-500">{filtered.length} illustrative records match these filters</p></div>
        <button type="button" onClick={exportCsv} disabled={!leads.some((lead) => lead.finalStatus === "qualified")} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"><Download aria-hidden="true" className="size-4" />Export CSV (demo)</button>
      </div>
      {exportMessage ? <p className="text-xs font-medium text-slate-600" role="status">{exportMessage}</p> : null}
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500"><SlidersHorizontal className="size-3.5" />Filter</span>
        <label className="sr-only" htmlFor="company-fit-filter">Company fit</label><select id="company-fit-filter" value={companyFit} onChange={updateFilter(setCompanyFit)} className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700"><option value="all">Company fit: All</option><option value="fit">Company fit: Fit</option><option value="no_fit">Company fit: No fit</option></select>
        <label className="sr-only" htmlFor="title-fit-filter">Title fit</label><select id="title-fit-filter" value={titleFit} onChange={updateFilter(setTitleFit)} className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700"><option value="all">Title fit: All</option><option value="fit">Title fit: Fit</option><option value="no_fit">Title fit: No fit</option></select>
        <label className="sr-only" htmlFor="final-status-filter">Final status</label><select id="final-status-filter" value={finalStatus} onChange={updateFilter(setFinalStatus)} className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700"><option value="all">Status: All</option><option value="qualified">Status: Qualified</option><option value="rejected">Status: Rejected</option></select>
      </div>
    </div>
    {filtered.length ? <>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[800px] border-collapse text-left">
          <caption className="sr-only">Demo lead qualification results</caption>
          <thead className="bg-slate-50 text-xs font-semibold text-slate-500"><tr>
            <th className="w-10 px-4 py-3"><input type="checkbox" aria-label="Select visible leads" checked={visible.length > 0 && visible.every((lead) => selected.has(lead.id))} onChange={toggleVisible} className="size-4 rounded border-slate-300 accent-blue-700" /></th>
            <th className="px-3 py-3">Email</th><th className="px-3 py-3">First name</th><th className="px-3 py-3">Company</th><th className="px-3 py-3">Company fit</th><th className="px-3 py-3">Title fit</th><th className="px-3 py-3">Final status</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100 text-sm">
            {visible.map((lead) => <tr key={lead.id} className="hover:bg-slate-50/80">
              <td className="px-4 py-3.5"><input type="checkbox" aria-label={`Select ${lead.email}`} checked={selected.has(lead.id)} onChange={() => toggle(lead.id)} className="size-4 rounded border-slate-300 accent-blue-700" /></td>
              <td className="px-3 py-3.5 font-medium text-slate-800">{lead.email}</td><td className="px-3 py-3.5 text-slate-700">{lead.firstName}</td><td className="px-3 py-3.5 text-slate-700">{lead.company}</td>
              <td className="px-3 py-3.5"><FitBadge value={lead.companyFit} /></td><td className="px-3 py-3.5"><FitBadge value={lead.titleFit} /></td><td className="px-3 py-3.5"><FinalStatusBadge status={lead.finalStatus} /></td>
            </tr>)}
          </tbody>
        </table>
      </div>
      <div className="flex flex-col gap-3 border-t border-slate-200 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <p className="text-xs text-slate-500">Showing {filtered.length ? (currentPage - 1) * pageSize + 1 : 0}–{Math.min(currentPage * pageSize, filtered.length)} of {filtered.length} demo rows{selected.size ? ` · ${selected.size} selected` : ""}</p>
        <div className="flex items-center gap-2"><button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={currentPage <= 1} aria-label="Previous page" className="flex size-8 items-center justify-center rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft className="size-4" /></button><span className="min-w-16 text-center text-xs font-medium text-slate-600">Page {currentPage} of {pageCount}</span><button type="button" onClick={() => setPage((value) => Math.min(pageCount, value + 1))} disabled={currentPage >= pageCount} aria-label="Next page" className="flex size-8 items-center justify-center rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><ChevronRight className="size-4" /></button></div>
      </div>
    </> : <div className="p-5"><EmptyState title="No leads match these filters" description="Change one or more fit or status filters to see the illustrative sample rows." /></div>}
    <p className="border-t border-slate-100 px-5 py-3 text-xs text-slate-500">Exports contain only the illustrative qualified demo rows and are named accordingly.</p>
  </section>;
}
