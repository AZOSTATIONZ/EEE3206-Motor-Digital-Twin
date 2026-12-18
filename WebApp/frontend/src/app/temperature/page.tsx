"use client";
import { PageTitle } from "@/components/PageTitle";
import { TemperaturePanel } from "@/components/panels";
import { TemperatureTrend } from "@/components/trends";
import { Note, Panel } from "@/components/ui";
import { DISPLAY_CONFIG } from "@/lib/displayConfig";

export default function TemperaturePage() {
  const c = DISPLAY_CONFIG;
  return (
    <div className="space-y-4">
      <PageTitle title="Temperature monitoring" subtitle="Motor temperature, its LabVIEW alarm level and trend." />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <TemperaturePanel size={260} />
          <Panel title="Reference limits">
            <ul className="space-y-1 text-sm">
              <li className="flex justify-between"><span className="text-plant-muted">Warning</span><span className="font-mono">{c.temperatureWarningC} °C</span></li>
              <li className="flex justify-between"><span className="text-plant-muted">Alarm</span><span className="font-mono">{c.temperatureAlarmC} °C</span></li>
              <li className="flex justify-between"><span className="text-plant-muted">Valid sensor range</span><span className="font-mono">-20 to 200 °C</span></li>
            </ul>
            <Note>Placeholder values from MDT Default Config.vi. They are not verified motor data and are shown only as guides; the alarm level is decided by LabVIEW.</Note>
          </Panel>
        </div>
        <div className="lg:col-span-2">
          <TemperatureTrend />
        </div>
      </div>
    </div>
  );
}
