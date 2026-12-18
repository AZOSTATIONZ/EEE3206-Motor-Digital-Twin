import type { Level } from "@mdt/shared";

/** ISA-101 style: Normal stays neutral grey/green, colour is reserved for abnormal states. */
export const LEVEL_STYLE: Record<Level, { text: string; bg: string; border: string; dot: string; label: string }> = {
  Normal: { text: "text-lvl-normal", bg: "bg-lvl-normal/10", border: "border-plant-line", dot: "bg-lvl-normal", label: "NORMAL" },
  Info: { text: "text-lvl-info", bg: "bg-lvl-info/10", border: "border-lvl-info/60", dot: "bg-lvl-info", label: "INFO" },
  Warning: { text: "text-lvl-warning", bg: "bg-lvl-warning/10", border: "border-lvl-warning/70", dot: "bg-lvl-warning", label: "WARNING" },
  Alarm: { text: "text-lvl-alarm", bg: "bg-lvl-alarm/15", border: "border-lvl-alarm", dot: "bg-lvl-alarm", label: "ALARM" },
  Critical: { text: "text-lvl-critical", bg: "bg-lvl-critical/20", border: "border-lvl-critical", dot: "bg-lvl-critical", label: "CRITICAL" },
};

export const LEVEL_ICON: Record<Level, string> = {
  Normal: "●",
  Info: "i",
  Warning: "▲",
  Alarm: "■",
  Critical: "◆",
};
