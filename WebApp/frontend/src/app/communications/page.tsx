"use client";
import { PageTitle } from "@/components/PageTitle";
import { FeedHealthPanel, SignalChain, WebLinkPanel } from "@/components/Diagnostics";
import { LinkPanel } from "@/components/panels";

export default function CommunicationsPage() {
  return (
    <div className="space-y-4">
      <PageTitle title="Communication diagnostics" subtitle="Health of every link from the motor node to this browser." />
      <SignalChain />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <LinkPanel />
        <FeedHealthPanel />
        <WebLinkPanel />
      </div>
    </div>
  );
}
