import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { StaticTelemetryProvider } from "@/lib/TelemetryProvider";
import { AlarmTable, LinkPanel, MotorStatusPanel, OverloadPanel, TemperaturePanel, VoltageChannels, VoltageSummary } from "@/components/panels";
import { SourceBadge, StatusBanner } from "@/components/AppShell";
import { OverviewHero } from "@/components/OverviewHero";
import type { ConnState } from "@/lib/trust";
import type { FeedStatus, TelemetryEnvelope } from "@mdt/shared";
import { envelope, feed } from "./fixtures";

function withData(ui: ReactNode, latest: TelemetryEnvelope | null = envelope(), f: FeedStatus | null = feed(), conn: ConnState = "open") {
  return render(
    <StaticTelemetryProvider value={{ conn, latest, feed: f }}>
      {ui}
    </StaticTelemetryProvider>,
  );
}

describe("VoltageChannels", () => {
  it("shows Va/Vb/Vc as NOT MEASURED and never as a number in Line to Line", () => {
    withData(<VoltageChannels />, envelope((s) => (s.voltage.channels[0]!.volts = 231)));
    for (const name of ["Va", "Vb", "Vc"]) {
      const card = screen.getByTestId(`channel-${name}`);
      expect(card).toHaveAttribute("data-measured", "false");
      expect(within(card).getByText(/not measured/i)).toBeInTheDocument();
      expect(card.textContent).not.toMatch(/\d{2,}/);
    }
    expect(screen.getByTestId("channel-Vab")).toHaveTextContent("395.7");
    expect(screen.getByTestId("channel-Vca")).toHaveTextContent("399.5");
  });

  it("shows --- for a measured channel with a sensor fault or null value", () => {
    withData(
      <VoltageChannels />,
      envelope((s) => {
        s.voltage.channels[3]!.sensor_fault = true;
        s.voltage.channels[3]!.volts = null;
        s.voltage.channels[4]!.volts = null;
      }),
    );
    expect(screen.getByTestId("channel-Vab")).toHaveTextContent("---");
    expect(screen.getByTestId("channel-Vab")).toHaveTextContent(/sensor fault/i);
    expect(screen.getByTestId("channel-Vbc")).toHaveTextContent(/no current value/i);
    expect(screen.getByTestId("channel-Vbc").textContent).not.toContain("0.0");
  });
});

describe("VoltageSummary", () => {
  it("labels estimated averages and shows null unbalance as ---", () => {
    withData(<VoltageSummary />, envelope((s) => {
      s.voltage.unbalance_pct = null;
      s.voltage.unbalance_basis = "Unbalance unavailable";
    }));
    expect(screen.getByTestId("phase-average")).toHaveTextContent(/estimated/);
    expect(screen.getByTestId("line-average")).toHaveTextContent(/measured/);
    expect(screen.getByTestId("unbalance")).toHaveTextContent("---");
  });
});

describe("TemperaturePanel", () => {
  it("shows the value and its level", () => {
    withData(<TemperaturePanel />, envelope((s) => {
      s.temperature.c = 72.4;
      s.temperature.level = "Warning";
    }));
    expect(screen.getByTestId("gauge-value")).toHaveTextContent("72.4");
    expect(screen.getAllByText("WARNING").length).toBeGreaterThan(0);
  });
  it("shows --- and SENSOR FAULT, never -127 or 0", () => {
    withData(<TemperaturePanel />, envelope((s) => {
      s.temperature.c = null;
      s.temperature.sensor_fault = true;
      s.temperature.level = "Alarm";
    }));
    expect(screen.getByTestId("gauge-value")).toHaveTextContent("---");
    expect(screen.getByText(/SENSOR FAULT/)).toBeInTheDocument();
  });
});

describe("Motor, overload and link", () => {
  it("shows UNKNOWN status from LabVIEW when data is not fresh", () => {
    withData(<MotorStatusPanel />, envelope((s) => {
      s.motor.data_fresh = false;
      s.motor.status_text = "UNKNOWN - NO CURRENT DATA";
      s.motor.starter_state = "Unknown";
      s.motor.run_status = "Unknown";
    }));
    expect(screen.getByTestId("motor-status-text")).toHaveTextContent("UNKNOWN - NO CURRENT DATA");
    expect(screen.getByText(/Starter state unknown/)).toBeInTheDocument();
    expect(screen.getByText("RUN STATE UNKNOWN")).toBeInTheDocument();
  });
  it("highlights the current starter stage", () => {
    withData(<MotorStatusPanel />);
    const current = document.querySelector('[aria-current="step"]');
    expect(current).toHaveTextContent("STAR");
  });
  it("shows an overload trip with its record", () => {
    withData(<OverloadPanel />, envelope((s) => {
      s.overload = { tripped: true, state_text: "TRIPPED", level: "Alarm", trip_starter_state: "Delta", trip_temperature_c: 61.2 };
    }));
    expect(screen.getByTestId("overload-state")).toHaveTextContent("TRIPPED");
    expect(screen.getByText("61.2 °C")).toBeInTheDocument();
  });
  it("shows link state and counters", () => {
    withData(<LinkPanel />);
    expect(screen.getByTestId("link-state")).toHaveTextContent("OK");
    expect(screen.getAllByText("1.3 s")).toHaveLength(2); // data age and gateway age
  });
});

describe("AlarmTable", () => {
  it("lists alarms with active / latched / acknowledged states", () => {
    withData(<AlarmTable />, envelope((s) => {
      s.alarms = [
        { code: "COMM.NODE_LOST", source: "Link", level: "Alarm", message: "Motor node lost", active: false, latched: true, acknowledged: false },
        { code: "VOLT.Vbc", source: "Voltage", level: "Critical", message: "Vbc phase loss", active: true, latched: true, acknowledged: false },
      ];
    }));
    expect(screen.getByTestId("alarm-counts")).toHaveTextContent("1 active · 2 unack.");
    const items = within(screen.getByTestId("alarm-list")).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("VOLT.Vbc"); // active first
    expect(items[1]).toHaveTextContent("cleared");
    expect(items[1]).toHaveTextContent("latched");
  });
  it("shows an empty state", () => {
    withData(<AlarmTable />);
    expect(screen.getByText(/No alarms/)).toBeInTheDocument();
  });
});

describe("source labelling and stale handling", () => {
  it("labels mock data unmistakably", () => {
    withData(<SourceBadge />, envelope(undefined, "mock"), feed("live", { source: "mock", mode: "mock", mock_active: true }));
    expect(screen.getByTestId("source-badge")).toHaveAttribute("data-source", "mock");
    expect(screen.getByTestId("source-badge")).toHaveTextContent(/MOCK DATA/);
  });
  it("labels LabVIEW data with its declared input", () => {
    withData(<SourceBadge />);
    expect(screen.getByTestId("source-badge")).toHaveTextContent(/LabVIEW · simulated sensors/);
  });
  it("shows no banner when live", () => {
    withData(<StatusBanner />);
    expect(screen.queryByTestId("status-banner")).toBeNull();
  });
  it("shows a connection-lost banner and marks panels NOT CURRENT", () => {
    withData(
      <>
        <StatusBanner />
        <VoltageSummary />
      </>,
      envelope(),
      feed(),
      "closed",
    );
    expect(screen.getByTestId("status-banner")).toHaveAttribute("data-trust", "disconnected");
    expect(screen.getByText("BACKEND CONNECTION LOST")).toBeInTheDocument();
    expect(screen.getByText("NOT CURRENT")).toBeInTheDocument();
  });
  it("replaces the hero status with NO CURRENT DATA when the feed is lost", () => {
    withData(<OverviewHero />, envelope(), feed("lost"));
    expect(screen.getByTestId("hero-status")).toHaveTextContent("NO CURRENT DATA");
    expect(screen.getByText(/Last known: RUNNING - STAR/)).toBeInTheDocument();
  });
});
