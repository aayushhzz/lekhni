// K09 §5. Owner-facing sync status. No technical terms in the text.
import type { SyncState } from "./engine";

export interface OwnerStatus {
  text: string;
  tone: "ok" | "warn" | "error";
}

export function ownerStatus(s: Pick<SyncState, "status" | "pending">): OwnerStatus {
  if (s.pending === 0) return { text: "Sab save ho gaya", tone: "ok" };
  if (s.status === "error") return { text: "Sync error, retry", tone: "error" };
  if (s.status === "offline") return { text: `Offline — ${s.pending} entries pending`, tone: "warn" };
  // Online and still pending: a batch is in flight or waiting out a retry. Shown as pending, not as an error.
  return { text: `${s.pending} entries pending`, tone: "warn" };
}
