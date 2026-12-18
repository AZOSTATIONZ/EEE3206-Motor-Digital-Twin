/**
 * How far the displayed values can be trusted, combining three independent layers:
 *   1. browser <-> backend WebSocket
 *   2. LabVIEW -> backend feed (backend watchdog)
 *   3. motor node -> LabVIEW LoRa link (snapshot.motor.data_fresh / snapshot.link)
 */
import type { FeedStatus, Level, TelemetryEnvelope } from "@mdt/shared";

export type ConnState = "connecting" | "open" | "closed";
export type Trust = "connecting" | "waiting" | "live" | "labview-link" | "feed-stale" | "feed-lost" | "disconnected";

export interface DisplayState {
  trust: Trust;
  /** true when the snapshot on screen is the current one (LabVIEW itself nulls stale values). */
  current: boolean;
  level: Level;
  title: string;
  detail: string;
}

export function deriveDisplayState(conn: ConnState, everConnected: boolean, feed: FeedStatus | null, latest: TelemetryEnvelope | null): DisplayState {
  if (conn !== "open") {
    if (!everConnected) {
      return { trust: "connecting", current: false, level: "Info", title: "CONNECTING TO BACKEND", detail: "Waiting for the monitoring server." };
    }
    return {
      trust: "disconnected",
      current: false,
      level: "Alarm",
      title: "BACKEND CONNECTION LOST",
      detail: latest ? "Showing the last values received. They are NOT current. Reconnecting automatically." : "Reconnecting automatically.",
    };
  }
  if (!latest || !feed || feed.state === "waiting") {
    return { trust: "waiting", current: false, level: "Info", title: "WAITING FOR TELEMETRY", detail: "The server is running but has not received a snapshot from LabVIEW yet." };
  }
  if (feed.state === "lost") {
    return { trust: "feed-lost", current: false, level: "Alarm", title: "TELEMETRY FEED LOST", detail: "No snapshot received from LabVIEW for over " + Math.round(feed.lost_after_ms / 1000) + " s. Values shown are NOT current." };
  }
  if (feed.state === "stale") {
    return { trust: "feed-stale", current: false, level: "Warning", title: "TELEMETRY STALE", detail: "No new snapshot from LabVIEW for over " + Math.round(feed.stale_after_ms / 1000) + " s. Values shown may be out of date." };
  }
  if (!latest.snapshot.motor.data_fresh) {
    return {
      trust: "labview-link",
      current: true,
      level: latest.snapshot.link.level === "Normal" ? "Warning" : latest.snapshot.link.level,
      title: `MOTOR NODE LINK: ${latest.snapshot.link.state_text}`,
      detail: "LabVIEW reports that motor data is not current. Measurements are withheld until the link recovers.",
    };
  }
  return { trust: "live", current: true, level: "Normal", title: "LIVE", detail: "" };
}
