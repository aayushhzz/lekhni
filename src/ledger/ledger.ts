// K03 §3–4. The ledger as pure functions. Each operation returns a NEW state or throws.
// A throw leaves the caller's state untouched, which gives the all-or-nothing write (K03 §4).

import { computeLine } from "../domain/tax";
import { perUnitBase } from "../domain/units";
import { balanceOf, checkBill } from "./invariants";
import type { Bill, BillLine, LedgerState, StoredEntry } from "./types";

const PREFIX_RE = /^[A-Z][A-Z0-9]*$/;
const BILL_NO_RE = /^([A-Z][A-Z0-9]*)\/(\d{4}-\d{2})\/(\d{4,})$/;

export class LedgerError extends Error {
  constructor(message: string, readonly code: "not_confirmed" | "not_found" | "already_reversed" | "invalid" | "invariant") {
    super(message);
    this.name = "LedgerError";
  }
}

export const emptyLedger = (): LedgerState => ({ entries: [], bills: [] });

/** Parses an ISO-8601 date or timestamp into UTC ms, validating the calendar date. */
function parseTimestamp(createdAt: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(createdAt);
  if (!m) throw new LedgerError(`bad date ${createdAt}`, "invalid");
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) {
    throw new LedgerError(`bad date ${createdAt}`, "invalid");
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    throw new LedgerError(`bad date ${createdAt}`, "invalid");
  }
  const parsed = Date.parse(createdAt);
  if (!Number.isFinite(parsed)) throw new LedgerError(`bad date ${createdAt}`, "invalid");
  return parsed;
}

/** K02 §6: the financial year (April to March) that a date falls in, e.g. "2026-11-29" → "2026-27". */
export function financialYearOf(createdAt: string): string {
  parseTimestamp(createdAt);
  const year = Number(createdAt.slice(0, 4));
  const month = Number(createdAt.slice(5, 7));
  const start = month >= 4 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/**
 * Incremental checks for one write (K13 §2). Only what the write changed is validated, so a write costs
 * a few cheap scans, not a full re-validation. Full checks live in invariants.ts and are the test oracle.
 */
function assertTransition(prev: LedgerState, next: LedgerState): void {
  const v: string[] = [];
  const pe = prev.entries;
  const ne = next.entries;

  if (ne.length < pe.length) v.push("I1 entries removed");
  for (let i = 0; i < Math.min(pe.length, ne.length); i++) {
    if (ne[i] !== pe[i]) {
      v.push(`I1 entry ${pe[i].id} changed or moved`);
      break;
    }
  }

  const pb = prev.bills;
  const nb = next.bills;

  for (let i = pe.length; i < ne.length; i++) {
    const e = ne[i];
    if (ne.findIndex((x) => x.id === e.id) !== i) v.push(`I1 duplicate entry id ${e.id}`);
    if (e.shopId.trim() === "") v.push(`I9 entry ${e.id} has empty shopId`);
    if (e.shopId !== ne[0].shopId) v.push(`I9 entry ${e.id} belongs to another shop`);
    if (!Number.isSafeInteger(e.amountPaise)) v.push(`I2 entry ${e.id} amount is not an integer paise value`);
    if ((e.kind === "credit_sale" || e.kind === "cash_sale") && e.amountPaise < 0) v.push(`I2 ${e.kind} ${e.id} is negative`);
    if (e.kind === "payment" && e.amountPaise > 0) v.push(`I2 payment ${e.id} is positive`);
    if ((e.kind === "credit_sale" || e.kind === "payment" || e.kind === "opening_balance") && e.customerId === null) {
      v.push(`I2 ${e.kind} ${e.id} has no customer`);
    }
    if (!e.confirmedByUser) v.push(`I6 money entry ${e.id} not confirmed by user`);
    if (e.kind !== "reversal" && e.reversesEntryId !== null) {
      v.push(`I4 non-reversal ${e.id} has reversesEntryId ${e.reversesEntryId}`);
    }
    if (e.kind !== "reversal" && e.billId !== null) {
      const b = nb.find((x) => x.id === e.billId);
      if (!b || b.entryId !== e.id) v.push(`I8 entry ${e.id} points at missing bill ${e.billId}`);
    }
    if (e.kind === "reversal") {
      const origIdx = ne.findIndex((x) => x.id === e.reversesEntryId);
      const orig = origIdx >= 0 ? ne[origIdx] : undefined;
      if (!orig) {
        v.push(`I4 reversal ${e.id} points at a missing entry`);
      } else {
        if (origIdx >= i) v.push(`I4 reversal ${e.id} appears before ${orig.id}`);
        if (orig.kind === "reversal") v.push(`I4 reversal ${e.id} reverses another reversal`);
        if (e.amountPaise !== -orig.amountPaise) v.push(`I4 reversal ${e.id} does not negate ${orig.id}`);
        if (e.customerId !== orig.customerId) v.push(`I4 reversal ${e.id} is for a different customer`);
        if (ne.some((x) => x.kind === "reversal" && x.reversesEntryId === orig.id && x.id !== e.id)) {
          v.push(`I4 entry ${orig.id} reversed more than once`);
        }
        if (orig.billId !== null) {
          const b = nb.find((x) => x.id === orig.billId);
          if (!b || b.status !== "cancelled") {
            v.push(`I8 reversal ${e.id} reverses bill ${orig.billId} without cancelling it`);
          }
        }
      }
    }
  }

  if (nb.length < pb.length) v.push("I8 bills removed");
  for (let i = 0; i < Math.min(pb.length, nb.length); i++) {
    const before = pb[i];
    const after = nb[i];
    if (after === before) continue;
    // An existing bill may change only by cancellation.
    if (after.id !== before.id || after.number !== before.number || before.status !== "issued" || after.status !== "cancelled") {
      v.push(`I8 bill ${before.number} changed outside cancellation`);
    } else if (!ne.some((x) => x.kind === "reversal" && x.reversesEntryId === after.entryId)) {
      v.push(`I8 bill ${after.number} cancelled but its entry is live`);
    }
  }

  for (let i = pb.length; i < nb.length; i++) {
    const b = nb[i];
    const entry = ne.find((x) => x.id === b.entryId);
    if (!entry || entry.billId !== b.id) v.push(`I8 bill ${b.number} has no matching ledger entry`);
    if (ne.length > 0 && b.shopId !== ne[0].shopId) v.push(`I9 bill ${b.number} belongs to another shop`);
    if (b.status !== "issued") v.push(`I8 new bill ${b.number} must be issued`);
    if (b.fy !== financialYearOf(b.createdAt)) v.push(`I7 bill ${b.number} year does not match its date`);
    const nm = BILL_NO_RE.exec(b.number);
    if (!nm || nm[2] !== b.fy) {
      v.push(`I7 bill number ${b.number} has the wrong format`);
    } else {
      const sameFy = pb.find((x) => x.fy === b.fy);
      if (sameFy && sameFy.number.split("/")[0] !== nm[1]) {
        v.push(`I7 bill ${b.number} changes prefix in ${b.fy}`);
      }
    }
    if (pb.some((x) => x.number === b.number)) v.push(`I7 bill number ${b.number} used twice`);
    const seq = pb.filter((x) => x.fy === b.fy).length + (i - pb.length) + 1;
    if (Number(b.number.split("/").pop()) !== seq) v.push(`I7 bill ${b.number} breaks the sequence (expected ${seq})`);
    for (const m of checkBill({ totalPaise: b.totalPaise, lines: b.lines })) v.push(m);
  }

  if (v.length) throw new LedgerError(v.join("; "), "invariant");
}

/** Adds one entry. Money entries must be confirmed by the user (I6). */
export function appendEntry(state: LedgerState, entry: StoredEntry): LedgerState {
  parseTimestamp(entry.createdAt);
  const cloned: StoredEntry = { ...entry };
  const next = { ...state, entries: [...state.entries, cloned] };
  assertTransition(state, next);
  return next;
}

/** Builds (and validates) the reversal of an entry. Does not save it. */
function buildReversal(
  state: LedgerState,
  p: { reversalId: string; entryId: string; createdAt: string; confirmedByUser: boolean; note?: string | null; source?: StoredEntry["source"] },
  opts: { allowBillEntry?: boolean } = {},
): StoredEntry {
  if (!p.confirmedByUser) throw new LedgerError("a reversal needs the shopkeeper's confirmation", "not_confirmed");
  const orig = state.entries.find((e) => e.id === p.entryId);
  if (!orig) throw new LedgerError(`entry ${p.entryId} not found`, "not_found");
  if (orig.kind === "reversal") throw new LedgerError("a reversal cannot be reversed", "invalid");
  if (orig.billId !== null && opts.allowBillEntry !== true) {
    throw new LedgerError(`entry ${orig.id} belongs to a bill; cancel the bill instead`, "invalid");
  }
  const revTs = parseTimestamp(p.createdAt);
  const origTs = parseTimestamp(orig.createdAt);
  if (revTs < origTs) throw new LedgerError("a reversal cannot predate the original entry", "invalid");
  if (financialYearOf(p.createdAt) > financialYearOf(orig.createdAt)) {
    throw new LedgerError(`cannot reverse entry ${orig.id} from a closed financial year`, "invalid");
  }
  if (state.entries.some((e) => e.kind === "reversal" && e.reversesEntryId === orig.id)) {
    throw new LedgerError(`entry ${orig.id} is already reversed`, "already_reversed");
  }
  return {
    id: p.reversalId,
    shopId: orig.shopId,
    customerId: orig.customerId,
    kind: "reversal",
    amountPaise: -orig.amountPaise,
    reversesEntryId: orig.id,
    confirmedByUser: true,
    billId: orig.billId,
    createdAt: p.createdAt,
    source: p.source ?? "text",
    note: p.note ?? null,
  };
}

/** Undo or correction of a plain entry (payment, opening balance). A bill's entry is undone through cancelBill. */
export function reverseEntry(
  state: LedgerState,
  p: { reversalId: string; entryId: string; createdAt: string; confirmedByUser: boolean; note?: string | null },
): LedgerState {
  return appendEntry(state, buildReversal(state, p));
}

export function balance(state: LedgerState, customerId: string): number {
  return balanceOf(state.entries, customerId);
}

/** Bill numbers within a financial year. Cancelled bills still count, so the sequence never has an unexplained gap. */
function nextNumber(state: LedgerState, prefix: string, fy: string): string {
  const used = state.bills.filter((b) => b.fy === fy).length;
  return `${prefix}/${fy}/${String(used + 1).padStart(4, "0")}`;
}

/**
 * Issues a bill and its ledger entry in one step (K03 §4). Credit bills need a customer.
 * Each line is recomputed with the tax rules (K02 §5): a wrong tax amount is refused, not saved.
 */
export function issueBill(
  state: LedgerState,
  p: {
    shopId: string;
    billId: string;
    entryId: string;
    prefix: string;
    fy: string;
    kind: "credit" | "cash";
    customerId: string | null;
    lines: BillLine[];
    totalPaise: number;
    createdAt: string;
    confirmedByUser: boolean;
    intraState?: boolean;
    source?: StoredEntry["source"];
  },
): LedgerState {
  if (!p.confirmedByUser) throw new LedgerError("a bill needs the shopkeeper's confirmation", "not_confirmed");
  if (!PREFIX_RE.test(p.prefix)) throw new LedgerError(`invalid bill prefix ${p.prefix}`, "invalid");
  if (p.kind === "credit" && p.customerId === null) throw new LedgerError("a credit bill needs a customer", "invalid");
  if (p.fy !== financialYearOf(p.createdAt)) throw new LedgerError(`bill year ${p.fy} does not match ${p.createdAt}`, "invalid");
  if (state.bills.some((b) => b.id === p.billId)) throw new LedgerError(`bill id ${p.billId} already exists`, "invalid");
  if (p.lines.length === 0) throw new LedgerError("a bill must have at least one line", "invalid");

  const intraState = p.intraState ?? true;
  const clonedLines: BillLine[] = [];
  for (const l of p.lines) {
    const unitFactor = perUnitBase(l.unit);
    if (unitFactor === null || unitFactor !== l.perUnitBase) {
      throw new LedgerError(`line ${l.itemName} has invalid unit ${l.unit} for perUnitBase ${l.perUnitBase}`, "invalid");
    }
    if (!Number.isFinite(l.qty) || l.qty < 0 || Math.abs(l.qty * l.perUnitBase - l.qtyBase) > 1e-9) {
      throw new LedgerError(`line ${l.itemName} qty ${l.qty} ${l.unit} does not match qtyBase ${l.qtyBase}`, "invalid");
    }
    const expected = computeLine({
      qtyBase: l.qtyBase, perUnitBase: l.perUnitBase, unitPricePaise: l.unitPricePaise,
      taxRatePercent: l.taxRatePercent, intraState, priceIncludesTax: l.priceIncludesTax === true,
    });
    if (expected.taxablePaise !== l.taxablePaise || expected.taxPaise !== l.taxPaise || expected.linePaise !== l.linePaise) {
      throw new LedgerError(`line ${l.itemName} does not match the tax rules`, "invariant");
    }
    clonedLines.push({ ...l });
  }
  const billViolations = checkBill({ totalPaise: p.totalPaise, lines: clonedLines });
  if (billViolations.length) throw new LedgerError(billViolations.join("; "), "invariant");

  const bill: Bill = {
    id: p.billId, shopId: p.shopId, fy: p.fy, number: nextNumber(state, p.prefix, p.fy), customerId: p.customerId,
    lines: clonedLines, totalPaise: p.totalPaise, entryId: p.entryId,
    status: "issued", cancelReason: null, createdAt: p.createdAt,
  };
  const entry: StoredEntry = {
    id: p.entryId,
    shopId: p.shopId,
    customerId: p.customerId,
    kind: p.kind === "credit" ? "credit_sale" : "cash_sale",
    amountPaise: p.totalPaise,
    reversesEntryId: null,
    confirmedByUser: true,
    billId: p.billId,
    createdAt: p.createdAt,
    source: p.source ?? "text",
    note: null,
  };
  const next: LedgerState = { entries: [...state.entries, entry], bills: [...state.bills, bill] };
  assertTransition(state, next);
  return next;
}

/** Cancels an issued bill: reverses its entry and marks it cancelled, in one checked step. The number is kept (K02 §6). */
export function cancelBill(
  state: LedgerState,
  p: { billId: string; reversalId: string; reason: string; createdAt: string; confirmedByUser: boolean },
): LedgerState {
  const bill = state.bills.find((b) => b.id === p.billId);
  if (!bill) throw new LedgerError(`bill ${p.billId} not found`, "not_found");
  if (bill.status !== "issued") throw new LedgerError(`bill ${bill.number} is already cancelled`, "invalid");
  if (p.reason.trim() === "") throw new LedgerError("a cancellation needs a reason", "invalid");

  const reversal = buildReversal(state, {
    reversalId: p.reversalId, entryId: bill.entryId, createdAt: p.createdAt,
    confirmedByUser: p.confirmedByUser, note: `cancel ${bill.number}: ${p.reason}`,
  }, { allowBillEntry: true });
  const next: LedgerState = {
    entries: [...state.entries, reversal],
    bills: state.bills.map((b) => (b.id === bill.id ? { ...b, status: "cancelled" as const, cancelReason: p.reason } : b)),
  };
  assertTransition(state, next);
  return next;
}
