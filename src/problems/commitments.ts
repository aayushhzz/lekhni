// K22 §2. Commitments are money the shop must pay out (kharche, supplier-free: the owner types them in). They live in
// their own append-only event log, never in the ledger (DECISIONS §5). Owner-only (K10). Amounts are integer paise (L1).
// Nothing here logs a label (K11). Time comes in as `now`.
import type { Actor } from "../auth/writes";
import { parseIsoDate } from "../config/tax";

export type CommitmentStatus = "open" | "paid" | "cancelled";

export interface Commitment {
  id: string;
  label: string;
  amountPaise: number;
  dueDate: string;        // YYYY-MM-DD (IST)
  createdAt: string;
  status: CommitmentStatus;
}

export interface CommitmentEvent {
  type: "create" | "status";
  id: string;
  at: string;
  label?: string;
  amountPaise?: number;
  dueDate?: string;
  status?: CommitmentStatus;   // status only: paid or cancelled
}

export interface CommitmentState { events: CommitmentEvent[] }

export interface Draft { label: string; amountPaise: number; dueDate: string }

/** A parse that is unsure asks instead of guessing (L4). Only a complete draft can be confirmed. */
export type Proposal = { kind: "confirm"; draft: Draft } | { kind: "clarify"; reason: "label" | "amount" | "due_date" };

export const emptyCommitments = (): CommitmentState => ({ events: [] });

const isYmd = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && parseIsoDate(s) !== null;

export function proposeCommitment(input: { label: unknown; amountPaise: unknown; dueDate: unknown }): Proposal {
  if (typeof input.label !== "string" || input.label.trim() === "") return { kind: "clarify", reason: "label" };
  if (typeof input.amountPaise !== "number" || !Number.isSafeInteger(input.amountPaise) || input.amountPaise <= 0) {
    return { kind: "clarify", reason: "amount" };
  }
  if (!isYmd(input.dueDate)) return { kind: "clarify", reason: "due_date" };
  return { kind: "confirm", draft: { label: input.label.trim(), amountPaise: input.amountPaise, dueDate: input.dueDate } };
}

/** Replays the log into one record per commitment, in the order they were added. */
export function commitmentsOf(state: CommitmentState): Commitment[] {
  const byId = new Map<string, Commitment>();
  for (const e of state.events) {
    if (e.type === "create") {
      byId.set(e.id, {
        id: e.id, label: e.label ?? "", amountPaise: e.amountPaise ?? 0, dueDate: e.dueDate ?? "", createdAt: e.at, status: "open",
      });
    } else {
      const c = byId.get(e.id);
      if (c && e.status) byId.set(e.id, { ...c, status: e.status });
    }
  }
  return [...byId.values()];
}

/** Adds one commitment. Owner only, and only after the owner confirmed the read-back (L3). Throws RangeError otherwise. */
export function addCommitment(
  actor: Pick<Actor, "role">, state: CommitmentState, draft: Draft, id: string, now: string, confirmedByUser: boolean,
): CommitmentState {
  if (actor.role !== "owner") throw new RangeError("only the owner can add a commitment");
  if (confirmedByUser !== true) throw new RangeError("a commitment needs the owner's confirmation");
  const p = proposeCommitment(draft);
  if (p.kind === "clarify") throw new RangeError(`commitment needs ${p.reason}`);
  if (commitmentsOf(state).some((c) => c.id === id)) throw new RangeError(`commitment ${id} already exists`);
  return {
    events: [...state.events, { type: "create", id, at: now, label: p.draft.label, amountPaise: p.draft.amountPaise, dueDate: p.draft.dueDate }],
  };
}

/** Marks an open commitment paid or cancelled. Appends an event; nothing is edited in place. Owner only. */
export function setCommitmentStatus(
  actor: Pick<Actor, "role">, state: CommitmentState, id: string, status: "paid" | "cancelled", now: string,
): CommitmentState {
  if (actor.role !== "owner") throw new RangeError("only the owner can change a commitment");
  const c = commitmentsOf(state).find((x) => x.id === id);
  if (!c) throw new RangeError(`commitment ${id} not found`);
  if (c.status !== "open") throw new RangeError(`commitment ${id} is already ${c.status}`);
  return { events: [...state.events, { type: "status", id, at: now, status }] };
}
