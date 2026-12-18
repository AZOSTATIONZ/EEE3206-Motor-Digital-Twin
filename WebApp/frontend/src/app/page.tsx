"use client";
import { OverviewHero } from "@/components/OverviewHero";
import { AlarmTable, LinkPanel, MotorStatusPanel, OverloadPanel, TemperaturePanel, VoltageSummary } from "@/components/panels";
import { VoltageTrend } from "@/components/trends";

export default function OverviewPage() {
  return (
    <div className="space-y-4">
      <OverviewHero />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <MotorStatusPanel compact />
        <TemperaturePanel size={220} />
        <VoltageSummary />
        <OverloadPanel />
        <LinkPanel compact />
        <AlarmTable limit={5} />
      </div>
      <VoltageTrend defaultWindow={120_000} />
    </div>
  );
}
