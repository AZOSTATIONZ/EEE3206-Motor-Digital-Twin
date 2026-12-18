/**
 * Option A ingestion (WEB_INTEGRATION_GUIDE.md section 2): Main Dashboard.vi writes the
 * mdt.snapshot.v1 JSON to "Snapshot Path" once per second when "Snapshot Enable" is TRUE.
 * This poller reads that file when its modification time or size changes.
 *
 * - The file is only read when it changed, and the store ignores repeated `time` values, so an
 *   unchanged file (LabVIEW stopped) lets the feed go stale instead of looking alive.
 * - A JSON parse failure is treated as a partially written file and retried on the next poll;
 *   it is only counted as a rejection if the same content still fails to parse.
 */
import { promises as fs } from "node:fs";
import type { TelemetryStore } from "../store/telemetryStore.js";

export interface FileWatcherStats {
  path: string;
  reads: number;
  parse_errors: number;
  missing: boolean;
  last_error: string | null;
}

export class SnapshotFileWatcher {
  private timer: NodeJS.Timeout | null = null;
  private lastSignature = "";
  private lastFailedContent: string | null = null;
  private busy = false;
  readonly stats: FileWatcherStats;

  constructor(
    private readonly path: string,
    private readonly store: TelemetryStore,
    private readonly pollMs: number,
  ) {
    this.stats = { path, reads: 0, parse_errors: 0, missing: false, last_error: null };
  }

  start(): void {
    if (this.timer) return;
    void this.poll();
    this.timer = setInterval(() => void this.poll(), this.pollMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async poll(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const st = await fs.stat(this.path);
      this.stats.missing = false;
      const signature = `${st.mtimeMs}:${st.size}`;
      if (signature === this.lastSignature) return;
      const text = (await fs.readFile(this.path, "utf8")).replace(/^\uFEFF/, "");
      this.stats.reads++;
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch (err) {
        this.stats.parse_errors++;
        this.stats.last_error = `JSON parse error: ${(err as Error).message}`;
        if (this.lastFailedContent === text) {
          // Same content failed twice: not a partial write, report it as a rejection.
          this.lastSignature = signature;
          this.store.recordRejection("file", [{ path: "(file)", message: this.stats.last_error }]);
        }
        this.lastFailedContent = text;
        return;
      }
      this.lastSignature = signature;
      this.lastFailedContent = null;
      const r = this.store.ingest(parsed, "labview", "file");
      this.stats.last_error = r.status === "rejected" ? r.errors.map((e) => `${e.path}: ${e.message}`).join("; ") : null;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      this.stats.missing = code === "ENOENT";
      this.stats.last_error = code === "ENOENT" ? "snapshot file not found" : (err as Error).message;
    } finally {
      this.busy = false;
    }
  }
}
