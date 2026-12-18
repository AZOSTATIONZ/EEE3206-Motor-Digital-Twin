import type { Metadata, Viewport } from "next";
import "./globals.css";
import { TelemetryProvider } from "@/lib/TelemetryProvider";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "Motor Digital Twin | EEE3206",
  description: "Read-only monitoring dashboard for the EEE3206 three-phase induction motor digital twin (LabVIEW mdt.snapshot.v1).",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0d1117",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <TelemetryProvider>
          <AppShell>{children}</AppShell>
        </TelemetryProvider>
      </body>
    </html>
  );
}
