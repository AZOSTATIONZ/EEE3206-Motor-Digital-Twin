"use client";
/**
 * Single WebSocket connection to the backend (/ws), shared by every page through context.
 *
 *  - exponential backoff reconnection with jitter
 *  - silence watchdog: the backend sends a feed heartbeat every second; if nothing arrives for
 *    SILENCE_TIMEOUT_MS the socket is treated as dead and re-opened
 *  - on (re)connect, trend history and the event log are re-fetched over REST
 *  - "reset" (mock -> live takeover) clears all client buffers so sources never mix
 *  - read-only: the client never sends commands
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";
import {
  toHistoryPoint,
  type AlarmEvent,
  type FeedStatus,
  type HistoryPoint,
  type ServerMessage,
  type TelemetryEnvelope,
} from "@mdt/shared";
import { backendBaseUrl, websocketUrl } from "./backend";
import { backoffDelay, SILENCE_TIMEOUT_MS } from "./reconnect";
import { appendPoint, mergeHistory } from "./trend";
import { deriveDisplayState, type ConnState, type DisplayState } from "./trust";

export interface TelemetryState {
  conn: ConnState;
  everConnected: boolean;
  attempts: number;
  reconnects: number;
  nextRetryAt: number | null;
  lastMessageAt: number | null;
  feed: FeedStatus | null;
  latest: TelemetryEnvelope | null;
  history: HistoryPoint[];
  events: AlarmEvent[];
  lastReset: string | null;
}

type Action =
  | { type: "connecting" }
  | { type: "open" }
  | { type: "closed"; nextRetryAt: number }
  | { type: "message"; msg: ServerMessage; at: number }
  | { type: "history"; points: HistoryPoint[] }
  | { type: "events-loaded"; events: AlarmEvent[] };

const EVENTS_CAP = 500;

export const initialState: TelemetryState = {
  conn: "connecting",
  everConnected: false,
  attempts: 0,
  reconnects: 0,
  nextRetryAt: null,
  lastMessageAt: null,
  feed: null,
  latest: null,
  history: [],
  events: [],
  lastReset: null,
};

export function reducer(state: TelemetryState, action: Action): TelemetryState {
  switch (action.type) {
    case "connecting":
      return { ...state, conn: "connecting", nextRetryAt: null };
    case "open":
      return {
        ...state,
        conn: "open",
        reconnects: state.everConnected ? state.reconnects + 1 : state.reconnects,
        everConnected: true,
        attempts: 0,
        lastMessageAt: Date.now(),
      };
    case "closed":
      return { ...state, conn: "closed", attempts: state.attempts + 1, nextRetryAt: action.nextRetryAt };
    case "history":
      return { ...state, history: mergeHistory(action.points, state.history.filter((p) => !action.points.length || p.seq > action.points[action.points.length - 1]!.seq)) };
    case "events-loaded":
      return { ...state, events: action.events };
    case "message": {
      const msg = action.msg;
      const s = { ...state, lastMessageAt: action.at };
      switch (msg.type) {
        case "hello":
          return { ...s, feed: msg.feed, latest: msg.latest };
        case "feed":
          return { ...s, feed: msg.feed };
        case "snapshot":
          return { ...s, latest: msg.data, history: appendPoint(state.history, toHistoryPoint(msg.data)) };
        case "events": {
          const merged = [...[...msg.events].reverse(), ...state.events.filter((e) => !msg.events.some((n) => n.id === e.id))];
          return { ...s, events: merged.slice(0, EVENTS_CAP) };
        }
        case "reset":
          return { ...s, latest: null, history: [], events: [], lastReset: msg.reason };
        default:
          return s;
      }
    }
  }
}

interface Ctx extends TelemetryState {
  display: DisplayState;
  now: number;
  backendUrl: string;
}

const TelemetryContext = createContext<Ctx | null>(null);

export function TelemetryProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const [now, setNow] = useState(() => Date.now());
  const [backendUrl, setBackendUrl] = useState("");
  const wsRef = useRef<WebSocket | null>(null);
  const retryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const attemptsRef = useRef(0);
  const lastMsgRef = useRef(0);
  const disposed = useRef(false);

  const loadRest = useCallback(async (base: string) => {
    try {
      const [h, e] = await Promise.all([
        fetch(`${base}/api/history?minutes=30&max_points=1800`).then((r) => r.json()),
        fetch(`${base}/api/events?limit=${EVENTS_CAP}`).then((r) => r.json()),
      ]);
      if (Array.isArray(h.points)) dispatch({ type: "history", points: h.points });
      if (Array.isArray(e.events)) dispatch({ type: "events-loaded", events: e.events });
    } catch {
      /* REST bootstrap is best effort; live updates continue over the socket */
    }
  }, []);

  const connect = useCallback(() => {
    if (disposed.current) return;
    const base = backendBaseUrl();
    setBackendUrl(base);
    dispatch({ type: "connecting" });
    let ws: WebSocket;
    try {
      ws = new WebSocket(websocketUrl(base));
    } catch {
      scheduleRetry();
      return;
    }
    wsRef.current = ws;
    ws.onopen = () => {
      attemptsRef.current = 0;
      lastMsgRef.current = Date.now();
      dispatch({ type: "open" });
      void loadRest(base);
    };
    ws.onmessage = (ev) => {
      lastMsgRef.current = Date.now();
      try {
        const msg = JSON.parse(String(ev.data)) as ServerMessage;
        dispatch({ type: "message", msg, at: lastMsgRef.current });
        if (msg.type === "reset") void loadRest(base);
      } catch {
        /* ignore malformed frames */
      }
    };
    ws.onclose = () => {
      if (wsRef.current === ws) {
        wsRef.current = null;
        scheduleRetry();
      }
    };
    ws.onerror = () => ws.close();

    function scheduleRetry() {
      if (disposed.current) return;
      const delay = backoffDelay(attemptsRef.current++);
      dispatch({ type: "closed", nextRetryAt: Date.now() + delay });
      retryRef.current = setTimeout(connect, delay);
    }
  }, [loadRest]);

  useEffect(() => {
    disposed.current = false;
    connect();
    const tick = setInterval(() => {
      const t = Date.now();
      setNow(t);
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN && t - lastMsgRef.current > SILENCE_TIMEOUT_MS) {
        ws.close(); // silent backend: force a reconnect
      }
    }, 1000);
    return () => {
      disposed.current = true;
      clearInterval(tick);
      if (retryRef.current) clearTimeout(retryRef.current);
      const ws = wsRef.current;
      wsRef.current = null;
      ws?.close();
    };
  }, [connect]);

  const display = useMemo(
    () => deriveDisplayState(state.conn, state.everConnected, state.feed, state.latest),
    [state.conn, state.everConnected, state.feed, state.latest],
  );

  const value = useMemo<Ctx>(() => ({ ...state, display, now, backendUrl }), [state, display, now, backendUrl]);
  return <TelemetryContext.Provider value={value}>{children}</TelemetryContext.Provider>;
}

export function useTelemetry(): Ctx {
  const ctx = useContext(TelemetryContext);
  if (!ctx) throw new Error("useTelemetry must be used inside <TelemetryProvider>");
  return ctx;
}

/** Test/preview helper: provide a fixed telemetry state without a socket. */
export function StaticTelemetryProvider({ value, children }: { value: Partial<Ctx> & Pick<TelemetryState, "conn">; children: ReactNode }) {
  const merged: Ctx = {
    ...initialState,
    everConnected: true,
    now: Date.now(),
    backendUrl: "http://localhost:4000",
    ...value,
    display: value.display ?? deriveDisplayState(value.conn, value.everConnected ?? true, value.feed ?? null, value.latest ?? null),
  };
  return <TelemetryContext.Provider value={merged}>{children}</TelemetryContext.Provider>;
}
