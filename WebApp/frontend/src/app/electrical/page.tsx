"use client";
import { PageTitle } from "@/components/PageTitle";
import { VoltageChannels, VoltageSummary } from "@/components/panels";
import { VoltageTrend } from "@/components/trends";

export default function ElectricalPage() {
  return (
    <div className="space-y-4">
      <PageTitle title="Electrical monitoring" subtitle="Three-phase supply voltage as processed by LabVIEW (RMS values, levels, averages and unbalance)." />
      <VoltageChannels />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <VoltageSummary />
        <div className="lg:col-span-2">
          <VoltageTrend />
        </div>
      </div>
    </div>
  );
}
