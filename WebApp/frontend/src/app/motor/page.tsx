"use client";
import { PageTitle } from "@/components/PageTitle";
import { MotorStatusPanel, OverloadPanel } from "@/components/panels";
import { StarterTimeline } from "@/components/trends";
import { Panel } from "@/components/ui";

export default function MotorPage() {
  return (
    <div className="space-y-4">
      <PageTitle title="Motor & starter status" subtitle="Star-delta starter sequence, run status and overload relay, as decoded by LabVIEW from the contactor auxiliary contacts." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <MotorStatusPanel />
        <div className="space-y-4">
          <OverloadPanel />
          <Panel title="Engineering limitations">
            <ul className="list-inside list-disc space-y-1.5 text-xs leading-relaxed text-plant-muted">
              <li>
                <span className="text-plant-text">Run state is inferred, not measured.</span> RUNNING is decoded from contactor auxiliary contacts; it does not prove that the shaft turns or current flows.
              </li>
              <li>
                <span className="text-plant-text">The 97-98 overload contact is not fail-safe.</span> A broken wire reads as “not tripped”.
              </li>
              <li>Short changeover gaps are only seen if the motor node sends event frames.</li>
              <li>This dashboard has no start/stop or reset controls by design.</li>
            </ul>
          </Panel>
        </div>
      </div>
      <StarterTimeline />
    </div>
  );
}
