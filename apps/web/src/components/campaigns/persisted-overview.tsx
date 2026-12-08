"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Building2, CheckCircle2, Download, Eye, LoaderCircle } from "lucide-react";
import { PageHeading } from "@/components/ui/page-heading";

type Data = {
  imported: number; rowsPersisted: number; retained: number; blankEmails: number; malformedEmails: number; duplicateEmails: number; malformedCsvRows: number; companyEligible: number; companyFit: number; companyNoFit: number; companyNeedsReview: number; companyPending: number; companyFailed: number; uniqueCompanies: number; companyLlmCalls: number; companyReused: number;
  eligibleTitle: number; titleFit: number; titleNoFit: number; titleNeedsReview: number; titlePending: number; titleFailed: number; titleProcessing: number; titleLlmCalls: number; titleReused: number; titleUniqueInputs: number; companyStatus: string; titleStatus: string;
  validationStatus: string; validationEligible: number; validationPassed: number; validationRejected: number; validationNeedsReview: number; personalEmailRejections: number; domainMismatches: number; unknownDomains: number; validationPersonNamesCleaned: number; validationCompanyNamesCleaned: number;
  finalStatus: string; finalEvaluated: number; finalQualified: number; finalNotQualified: number; finalNeedsReview: number; finalPending: number; finalFailed: number;
};
type Metric = readonly [string, number | string, typeof Building2];

export function PersistedOverview({ campaignId }: { campaignId: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => {
      void Promise.all([
        fetch(`/api/campaigns/${campaignId}/processing`, { cache: "no-store" }),
        fetch(`/api/campaigns/${campaignId}/company-fit`, { cache: "no-store" }),
        fetch(`/api/campaigns/${campaignId}/title-fit`, { cache: "no-store" }),
        fetch(`/api/campaigns/${campaignId}/validation`, { cache: "no-store" }),
        fetch(`/api/campaigns/${campaignId}/final-qualification`, { cache: "no-store" }),
      ]).then(async ([importResponse, companyResponse, titleResponse, validationResponse, finalResponse]) => {
        const [imp, company, title, validation, final] = await Promise.all([importResponse.json(), companyResponse.json(), titleResponse.json(), validationResponse.json(), finalResponse.json()]);
        if (!importResponse.ok || !companyResponse.ok || !titleResponse.ok || !validationResponse.ok || !finalResponse.ok) throw new Error(imp?.error?.message || company?.error?.message || title?.error?.message || validation?.error?.message || final?.error?.message || "Campaign metrics could not be loaded.");
        setData({
          imported: imp.data?.counters?.totalDataRowsEncountered ?? 0,
          rowsPersisted: imp.data?.counters?.rowsSuccessfullyPersisted ?? 0,
          retained: imp.data?.counters?.validUniqueEmailRowsRetained ?? 0,
          blankEmails: imp.data?.counters?.blankEmailRows ?? 0,
          malformedEmails: imp.data?.counters?.malformedEmailRows ?? 0,
          duplicateEmails: imp.data?.counters?.duplicateEmailRows ?? 0,
          malformedCsvRows: imp.data?.counters?.malformedCsvRows ?? 0,
          companyEligible: company.data?.counters?.totalRetainedLeads ?? 0,
          companyFit: company.data?.counters?.companyFitResults ?? 0,
          companyNoFit: company.data?.counters?.companyNoFitResults ?? 0,
          companyNeedsReview: company.data?.counters?.companyNeedsReviewResults ?? 0,
          companyPending: company.data?.counters?.pendingEvaluations ?? 0,
          companyFailed: company.data?.counters?.failedEvaluations ?? 0,
          uniqueCompanies: company.data?.counters?.uniqueCompanyEvaluationInputs ?? 0,
          companyLlmCalls: company.data?.counters?.llmEvaluationsExecuted ?? 0,
          companyReused: company.data?.counters?.cachedEvaluationsReused ?? 0,
          eligibleTitle: title.data?.counters?.eligibleTitleFitLeads ?? 0,
          titleFit: title.data?.counters?.titleFit ?? 0,
          titleNoFit: title.data?.counters?.titleNoFit ?? 0,
          titleNeedsReview: title.data?.counters?.titleNeedsReview ?? 0,
          titlePending: title.data?.counters?.pendingTitleFit ?? 0,
          titleFailed: title.data?.counters?.failedTitleFit ?? 0,
          titleProcessing: title.data?.counters?.processingTitleFit ?? 0,
          titleLlmCalls: title.data?.counters?.llmCalls ?? 0,
          titleReused: title.data?.counters?.cachedEvaluationsReused ?? 0,
          titleUniqueInputs: title.data?.counters?.uniqueTitleInputs ?? 0,
          companyStatus: company.data?.job?.status ?? "not started",
          titleStatus: title.data?.job?.status ?? "not started",
          validationStatus: validation.data?.job?.status ?? "not started",
          validationEligible: validation.data?.counters?.eligible ?? 0,
          validationPassed: validation.data?.counters?.passed ?? 0,
          validationRejected: validation.data?.counters?.rejected ?? 0,
          validationNeedsReview: validation.data?.counters?.needsReview ?? 0,
          personalEmailRejections: validation.data?.counters?.personalEmailRejections ?? 0,
          domainMismatches: validation.data?.counters?.domainMismatches ?? 0,
          unknownDomains: validation.data?.counters?.unknownDomains ?? 0,
          validationPersonNamesCleaned: validation.data?.counters?.personNamesCleaned ?? 0,
          validationCompanyNamesCleaned: validation.data?.counters?.companyNamesCleaned ?? 0,
          finalStatus: final.data?.job?.status ?? "not started",
          finalEvaluated: final.data?.counters?.totalEvaluated ?? 0,
          finalQualified: final.data?.counters?.qualified ?? 0,
          finalNotQualified: final.data?.counters?.notQualified ?? 0,
          finalNeedsReview: final.data?.counters?.needsReview ?? 0,
          finalPending: final.data?.counters?.pending ?? 0,
          finalFailed: final.data?.counters?.failed ?? 0,
        });
      }).catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Campaign metrics could not be loaded.")).finally(() => setLoading(false));
    }, 0);
    return () => clearTimeout(timer);
  }, [campaignId]);

  const importMetrics: Metric[] = data ? [["CSV data rows", data.imported, Download], ["Rows persisted", data.rowsPersisted, Download], ["Unique leads retained", data.retained, CheckCircle2], ["Blank email rows", data.blankEmails, Eye], ["Malformed email rows", data.malformedEmails, Eye], ["Duplicate email rows", data.duplicateEmails, Eye], ["Malformed CSV rows", data.malformedCsvRows, Eye]] : [];
  const companyMetrics: Metric[] = data ? [["Eligible leads", data.companyEligible, Building2], ["Company fit", data.companyFit, Building2], ["Company no fit", data.companyNoFit, Eye], ["Company needs review", data.companyNeedsReview, Eye], ["Pending evaluations", data.companyPending, LoaderCircle], ["Failed evaluations", data.companyFailed, Eye], ["Unique company inputs", data.uniqueCompanies, Building2], ["Actual LLM calls / cache reuse", `${data.companyLlmCalls.toLocaleString()} / ${data.companyReused.toLocaleString()}`, CheckCircle2]] : [];
  const titleMetrics: Metric[] = data ? [["Eligible title-fit leads", data.eligibleTitle, CheckCircle2], ["Title fit", data.titleFit, CheckCircle2], ["Title no fit", data.titleNoFit, Eye], ["Title needs review", data.titleNeedsReview, Eye], ["Title pending", data.titlePending, LoaderCircle], ["Title failed", data.titleFailed, Eye], ["Unique title inputs", data.titleUniqueInputs, Building2], ["Actual LLM calls / cache reuse", `${data.titleLlmCalls.toLocaleString()} / ${data.titleReused.toLocaleString()}`, CheckCircle2]] : [];
  const validationMetrics: Metric[] = data ? [["Eligible for validation", data.validationEligible, Building2], ["Passed validation", data.validationPassed, CheckCircle2], ["Rejected", data.validationRejected, Eye], ["Needs review", data.validationNeedsReview, Eye], ["Personal email rejections", data.personalEmailRejections, Eye], ["Company domain mismatches", data.domainMismatches, Eye], ["Missing or uncertain domains", data.unknownDomains, Eye], ["Person names cleaned", data.validationPersonNamesCleaned, CheckCircle2], ["Company names cleaned", data.validationCompanyNamesCleaned, CheckCircle2]] : [];
  const finalMetrics: Metric[] = data ? [["Total evaluated", data.finalEvaluated, Building2], ["Qualified", data.finalQualified, CheckCircle2], ["Not qualified", data.finalNotQualified, Eye], ["Needs review", data.finalNeedsReview, Eye], ["Pending", data.finalPending, LoaderCircle], ["Failed job attempts", data.finalFailed, Eye]] : [];

  return <>
    <PageHeading title="Campaign overview" description="Compare imported rows, retained leads, stage decisions, cache reuse, model calls, and final qualification for this campaign." action={<Link href={`/campaigns/${campaignId}/processing`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50">View processing <ArrowRight className="size-4" /></Link>} />
    {error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">{error}</p> : null}
    {loading ? <div className="h-36 animate-pulse rounded-2xl bg-slate-100" aria-label="Loading campaign metrics" /> : <>
      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">Company-fit job: <span className="font-semibold text-slate-900">{data?.companyStatus}</span></div><div className="rounded-xl border border-indigo-200 bg-indigo-50/40 px-4 py-3 text-sm text-slate-600">Title-fit job: <span className="font-semibold text-slate-900">{data?.titleStatus}</span></div><div className="rounded-xl border border-violet-200 bg-violet-50/40 px-4 py-3 text-sm text-slate-600">Validation job: <span className="font-semibold text-slate-900">{data?.validationStatus}</span></div><div className="rounded-xl border border-emerald-200 bg-emerald-50/40 px-4 py-3 text-sm text-slate-600">Final qualification: <span className="font-semibold text-slate-900">{data?.finalStatus}</span></div></div>
      <MetricSection title="Preprocessing" metrics={importMetrics} />
      <MetricSection title="Company fit" metrics={companyMetrics} />
      <MetricSection title="Title fit" metrics={titleMetrics} accent="indigo" />
      <MetricSection title="Deterministic validation" metrics={validationMetrics} accent="indigo" />
      <MetricSection title="Final qualification" metrics={finalMetrics} accent="indigo" />
      <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5"><h2 className="font-semibold text-slate-900">Evaluation boundary</h2><p className="mt-1 text-sm leading-6 text-slate-600">Only leads with a current persisted company-fit result of <span className="font-semibold">fit</span> are eligible for title-fit evaluation. Title evidence is evaluated and stored separately.</p></section>
    </>}
  </>;
}

function MetricSection({ title, metrics, accent = "blue" }: { title: string; metrics: readonly Metric[]; accent?: "blue" | "indigo" }) {
  return <section className="mt-5"><h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">{title}</h2><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{metrics.map(([label, value, Icon]) => <article key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="flex items-center justify-between gap-3"><p className="text-xs font-semibold text-slate-500">{label}</p><span className={`flex size-8 items-center justify-center rounded-lg ${accent === "indigo" ? "bg-indigo-50 text-indigo-700" : "bg-blue-50 text-blue-700"}`}><Icon className="size-4" /></span></div><p className="mt-3 text-2xl font-semibold tracking-tight text-slate-950 tabular-nums">{typeof value === "number" ? value.toLocaleString() : value}</p></article>)}</div></section>;
}
