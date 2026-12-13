// K09 §6. The browser's Transport: talks to scripts/sync-server.mjs over HTTP. This is the edge, so it is the only sync
// module that calls fetch. Network failures become NetworkError (the engine backs off); other bad answers become ServerError.
import { NetworkError, ServerError, type PushRow, type ServerRecord, type Transport } from "./engine";

export interface SyncConfig {
  /** e.g. http://127.0.0.1:8787 (no trailing slash needed). */
  url: string;
  /** Bearer token the server was started with. */
  token: string;
}

export function httpTransport(cfg: SyncConfig, fetchFn: typeof fetch = fetch): Transport {
  const base = cfg.url.replace(/\/+$/, "");
  const headers = { authorization: `Bearer ${cfg.token}`, "content-type": "application/json" };

  async function call(path: string, init: RequestInit): Promise<unknown> {
    let res: Response;
    try {
      res = await fetchFn(base + path, { ...init, headers });
    } catch {
      throw new NetworkError("fetch failed");
    }
    if (!res.ok) throw new ServerError(res.status);
    try {
      return await res.json();
    } catch {
      throw new ServerError(502);
    }
  }

  return {
    async push(rows: PushRow[]): Promise<{ acked: string[] }> {
      const body = (await call("/api/sync/push", { method: "POST", body: JSON.stringify({ rows }) })) as { acked?: unknown };
      return { acked: Array.isArray(body.acked) ? body.acked.filter((x): x is string => typeof x === "string") : [] };
    },
    async pull(): Promise<ServerRecord[]> {
      const body = (await call("/api/sync/pull", { method: "GET" })) as { records?: ServerRecord[] };
      return Array.isArray(body.records) ? body.records : [];
    },
  };
}
