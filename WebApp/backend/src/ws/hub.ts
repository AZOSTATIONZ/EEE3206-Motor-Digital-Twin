/**
 * WebSocket hub on path /ws. Every client receives:
 *  - "hello" on connect (current feed status + latest snapshot, if any)
 *  - "snapshot" for every accepted snapshot
 *  - "events" for derived alarm events
 *  - "feed" once per feed tick (a heartbeat the browser uses to detect a silent backend)
 *  - "reset" when history is cleared (mock -> live takeover)
 * Server-side ping/pong drops dead connections. Clients cannot send commands: incoming
 * messages are ignored (the web application has no control path to LabVIEW or the motor).
 */
import type { Server } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import type { ServerMessage } from "@mdt/shared";
import type { TelemetryStore } from "../store/telemetryStore.js";

type Tracked = WebSocket & { isAlive?: boolean };

export class WsHub {
  readonly wss: WebSocketServer;
  private pingTimer: NodeJS.Timeout;

  constructor(server: Server, private readonly store: TelemetryStore, pingMs = 15000) {
    this.wss = new WebSocketServer({ server, path: "/ws", maxPayload: 4096 });
    this.wss.on("connection", (socket: Tracked) => {
      socket.isAlive = true;
      socket.on("pong", () => (socket.isAlive = true));
      socket.on("message", () => {
        /* read-only channel: ignore client messages */
      });
      socket.on("error", () => socket.terminate());
      this.send(socket, { type: "hello", feed: store.feedStatus(), latest: store.latestEnvelope });
    });
    this.pingTimer = setInterval(() => {
      for (const c of this.wss.clients as Set<Tracked>) {
        if (c.isAlive === false) {
          c.terminate();
          continue;
        }
        c.isAlive = false;
        c.ping();
      }
    }, pingMs);

    store.on("snapshot", (data) => this.broadcast({ type: "snapshot", data }));
    store.on("events", (events) => this.broadcast({ type: "events", events }));
    store.on("feed", (feed) => this.broadcast({ type: "feed", feed }));
    store.on("reset", (reason: string) => this.broadcast({ type: "reset", reason }));
  }

  get clientCount(): number {
    return this.wss.clients.size;
  }

  private send(socket: WebSocket, msg: ServerMessage): void {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(msg));
  }

  broadcast(msg: ServerMessage): void {
    const text = JSON.stringify(msg);
    for (const c of this.wss.clients) if (c.readyState === WebSocket.OPEN) c.send(text);
  }

  close(): Promise<void> {
    clearInterval(this.pingTimer);
    for (const c of this.wss.clients) c.terminate();
    return new Promise((resolve) => this.wss.close(() => resolve()));
  }
}
