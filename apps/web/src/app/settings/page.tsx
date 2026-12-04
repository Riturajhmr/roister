import { Settings2 } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeading } from "@/components/ui/page-heading";

export default function SettingsPage() {
  return <>
    <PageHeading eyebrow="Workspace" title="Settings" description="Workspace settings will be available when account and integration services are connected." />
    <EmptyState title="Settings are not connected yet" description="There are no settings stored for this workspace. No account, provider, or storage configuration has been saved." icon={<Settings2 aria-hidden="true" className="size-5" />} />
  </>;
}
