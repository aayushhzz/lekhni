// Test doubles for sync. FAKE: the server is an in-memory map, not the real API (K09 §6 is not built).
import { NetworkError, ServerError, type PushRow, type ServerRecord, type Transport } from "./engine";

/** Stores each row once by id; a repeated id is acked again without a second copy. Entries also dedupe by record id. */
export class FakeServer {
  private readonly rows = new Map<string, PushRow>();
  private readonly entries = new Map<string, unknown>();
  pushCalls = 0;

  push(rows: PushRow[]): { acked: string[] } {
    this.pushCalls += 1;
    for (const r of rows) {
      if (this.rows.has(r.id)) continue;
      this.rows.set(r.id, { ...r });
      if (r.table === "entries" && !this.entries.has(r.recordId)) this.entries.set(r.recordId, r.payload);
    }
    return { acked: rows.map((r) => r.id) };
  }

  pull(): ServerRecord[] {
    return [...this.entries].map(([recordId, payload]) => ({ table: "entries", recordId, payload }));
  }

  get entryCount(): number {
    return this.entries.size;
  }

  get rowCount(): number {
    return this.rows.size;
  }
}

/**
 * Fake network in front of a FakeServer. Failures are queued so a test can say exactly which call fails:
 * - `offline`: no request reaches the server (NetworkError).
 * - `dropResponses`: the server stores the batch, then the response is lost (NetworkError). The lost-ack case.
 * - `rejectNext`: the server returns 500 without storing anything (ServerError).
 * - `ackLimit`: the next push stores everything but acks only the first N rows.
 */
export class FakeNetwork implements Transport {
  offline = false;
  dropResponses = 0;
  rejectNext = 0;
  ackLimit: number | null = null;

  constructor(readonly server: FakeServer) {}

  async push(rows: PushRow[]): Promise<{ acked: string[] }> {
    if (this.offline) throw new NetworkError("offline");
    if (this.rejectNext > 0) {
      this.rejectNext -= 1;
      throw new ServerError(500);
    }
    const res = this.server.push(rows);
    if (this.dropResponses > 0) {
      this.dropResponses -= 1;
      throw new NetworkError("response lost");
    }
    if (this.ackLimit !== null) {
      const limit = this.ackLimit;
      this.ackLimit = null;
      return { acked: res.acked.slice(0, limit) };
    }
    return res;
  }

  async pull(): Promise<ServerRecord[]> {
    if (this.offline) throw new NetworkError("offline");
    return this.server.pull();
  }
}
