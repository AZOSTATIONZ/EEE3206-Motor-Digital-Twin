"use client";
import { PageTitle } from "@/components/PageTitle";
import { AlarmTable, EventLog } from "@/components/panels";

export default function AlarmsPage() {
  return (
    <div className="space-y-4">
      <PageTitle title="Alarms & events" subtitle="The current LabVIEW alarm list and the event log observed by the web server." />
      <AlarmTable />
      <EventLog />
    </div>
  );
}
