import type { HistoryPoint } from "@mdt/shared";

export const CLIENT_HISTORY_CAPACITY = 3600;

/** Append a point (ignoring duplicates/out-of-order seq) and cap the buffer. */
export function appendPoint(buf: HistoryPoint[], p: HistoryPoint, cap = CLIENT_HISTORY_CAPACITY): HistoryPoint[] {
  const last = buf[buf.length - 1];
  if (last && (p.seq <= last.seq && p.source === last.source)) return buf;
  if (last && p.source !== last.source) buf = buf.filter((x) => x.source === p.source); // never mix sources
  const next = [...buf, p];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

/** Merge a fetched history with points already received live. */
export function mergeHistory(fetched: HistoryPoint[], live: HistoryPoint[], cap = CLIENT_HISTORY_CAPACITY): HistoryPoint[] {
  let out = [...fetched];
  for (const p of live) out = appendPoint(out, p, cap);
  return out;
}

export function windowPoints(buf: HistoryPoint[], minutes: number, nowMs: number): HistoryPoint[] {
  const since = nowMs - minutes * 60_000;
  return buf.filter((p) => Date.parse(p.received_at) >= since);
}
