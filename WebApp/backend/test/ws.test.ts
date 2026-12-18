import { describe, it, expect, afterEach } from "vitest";
import WebSocket from "ws";
import type { ServerMessage } from "@mdt/shared";
import { loadConfig } from "../src/config.js";
import { createMdtServer, type MdtServer } from "../src/app.js";
import { sample } from "./helpers.js";

let mdt: MdtServer;
afterEach(async () => {
  await mdt?.close();
});

function collect(url: string) {
  const ws = new WebSocket(url);
  const msgs: ServerMessage[] = [];
  ws.on("message", (d) => msgs.push(JSON.parse(d.toString())));
  const waitFor = async (pred: (m: ServerMessage) => boolean, timeout = 3000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const m = msgs.find(pred);
      if (m) return m;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error("timeout waiting for message");
  };
  return { ws, msgs, waitFor, open: new Promise((r) => ws.once("open", r)) };
}

describe("WebSocket /ws", () => {
  it("sends hello, broadcasts snapshots and events, and heartbeats feed status", async () => {
    mdt = createMdtServer(loadConfig({ PORT: "0", HOST: "127.0.0.1", FEED_TICK_MS: "50", FEED_STALE_MS: "150", FEED_LOST_MS: "400" }));
    const { port } = await mdt.listen();
    const c = collect(`ws://127.0.0.1:${port}/ws`);
    await c.open;
    const hello = await c.waitFor((m) => m.type === "hello");
    expect(hello.type === "hello" && hello.feed.state).toBe("waiting");

    const res = await fetch(`http://127.0.0.1:${port}/api/telemetry`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(
        sample(new Date().toISOString(), (s) => {
          s.alarms = [{ code: "COMM.SEQ_GAP", source: "Link", level: "Warning", message: "gap", active: true, latched: false, acknowledged: false }];
        }),
      ),
    });
    expect(res.status).toBe(202);
    const snap = await c.waitFor((m) => m.type === "snapshot");
    expect(snap.type === "snapshot" && snap.data.snapshot.voltage.channels[3]!.volts).toBe(395.7);
    const ev = await c.waitFor((m) => m.type === "events");
    expect(ev.type === "events" && ev.events[0]!.code).toBe("COMM.SEQ_GAP");

    // No further data: feed must go stale then lost.
    await c.waitFor((m) => m.type === "feed" && m.feed.state === "stale");
    await c.waitFor((m) => m.type === "feed" && m.feed.state === "lost");
    c.ws.close();
  });

  it("a late-joining client receives the latest snapshot in hello", async () => {
    mdt = createMdtServer(loadConfig({ PORT: "0", HOST: "127.0.0.1" }));
    const { port } = await mdt.listen();
    mdt.store.ingest(sample(new Date().toISOString()), "labview", "file");
    const c = collect(`ws://127.0.0.1:${port}/ws`);
    const hello = await c.waitFor((m) => m.type === "hello");
    expect(hello.type === "hello" && hello.latest?.meta.transport).toBe("file");
    c.ws.close();
  });

  it("rejects other upgrade paths", async () => {
    mdt = createMdtServer(loadConfig({ PORT: "0", HOST: "127.0.0.1" }));
    const { port } = await mdt.listen();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/other`);
    await new Promise<void>((resolve) => ws.on("error", () => resolve()));
  });
});
