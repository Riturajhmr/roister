import { PromptCard } from "@/components/prompts/prompt-card";
import { PageHeading } from "@/components/ui/page-heading";
import { hasDemoResults, isDemoCampaign } from "@/lib/mock/demo-data";
import { EmptyState } from "@/components/ui/empty-state";
import { PersistedPrompts } from "@/components/prompts/persisted-prompts";

export default async function PromptsPage({ params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  if (!isDemoCampaign(campaignId)) return <><PageHeading title="ICP and prompts" description="Review extracted ICP evidence and edit versioned company-fit and title-fit prompt templates." /><PersistedPrompts campaignId={campaignId} /></>;
  if (!hasDemoResults(campaignId)) return <EmptyState title="No prompts in this example" description="This failed-job example is only included to show processing recovery states. There are no prompt or lead results attached to it." />;
  return <>
    <PageHeading title="Prompts" description="Review the prompt text associated with company and title fit evaluation." />
    <div className="mb-5 rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm leading-5 text-blue-950">Prompt generation and version storage are not connected. The text below is a clearly marked example placeholder.</div>
    <div className="space-y-5">
      <PromptCard title="Company-Fit Prompt" fitStage="Company fit" version={1} example={`[EXAMPLE PLACEHOLDER — NOT GENERATED]\n\nA company-fit prompt will appear here after ICP extraction is implemented. It will evaluate company information against the campaign's selected ICP criteria and return a structured fit decision with a reason.`} />
      <PromptCard title="Title-Fit Prompt" fitStage="Title fit" version={1} example={`[EXAMPLE PLACEHOLDER — NOT GENERATED]\n\nA title-fit prompt will appear here after prompt generation is implemented. It will run only after a company passes company-fit evaluation.`} />
    </div>
  </>;
}
