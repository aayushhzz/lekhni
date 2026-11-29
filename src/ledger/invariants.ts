// Full-ledger checks (K13 §2). The ledger runs cheaper incremental checks on each write (ledger.ts);
// these full checks are the independent oracle used by the tests and the property test.

export type EntryKind = "credit_sale" | "cash_sale" | "payment" | "reversal" | "opening_balance";

export interface LedgerEntry {
  id: string;
  customerId: string | null;
  kind: EntryKind;
  amountPaise: number; // sign follows K03 §2
  reversesEntryId: string | null;
  confirmedByUser: boolean;
}

/** K03 §2: cash sales never change a balance, and neither does the reversal of a cash sale. */
export function balanceOf(entries: LedgerEntry[], customerId: string): number {
  const cashIds = new Set(entries.filter((e) => e.kind === "cash_sale").map((e) => e.id));
  return entries
    .filter(
      (e) =>
        e.customerId === customerId &&
        e.kind !== "cash_sale" &&
        !(e.kind === "reversal" && e.reversesEntryId !== null && cashIds.has(e.reversesEntryId)),
    )
    .reduce((sum, e) => sum + e.amountPaise, 0);
}

/** Shallow value comparison: entries are flat records, so this is O(keys) and needs no JSON. */
function sameEntry(a: object, b: object): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
}

/** I1 append-only, I2 integers and sign, I4 reversal, I6 confirmed money. */
export function checkLedger(prev: LedgerEntry[], next: LedgerEntry[]): string[] {
  const out: string[] = [];

  if (next.length < prev.length) out.push("I1 entries removed");
  prev.forEach((p, i) => {
    const n = next[i];
    if (!n || !sameEntry(p, n)) out.push(`I1 entry ${p.id} changed or moved`);
  });

  const ids = new Set<string>();
  for (const e of next) {
    if (ids.has(e.id)) out.push(`I1 duplicate entry id ${e.id}`);
    ids.add(e.id);
  }

  const byId = new Map(next.map((e, idx) => [e.id, { entry: e, idx }]));
  const reversalsOf = new Map<string, number>();

  for (let idx = 0; idx < next.length; idx++) {
    const e = next[idx];
    if (!Number.isSafeInteger(e.amountPaise)) out.push(`I2 entry ${e.id} amount is not an integer paise value`);
    if (e.kind === "credit_sale" && e.amountPaise < 0) out.push(`I2 credit_sale ${e.id} is negative`);
    if (e.kind === "cash_sale" && e.amountPaise < 0) out.push(`I2 cash_sale ${e.id} is negative`);
    if (e.kind === "payment" && e.amountPaise > 0) out.push(`I2 payment ${e.id} is positive`);
    if ((e.kind === "credit_sale" || e.kind === "payment" || e.kind === "opening_balance") && e.customerId === null) {
      out.push(`I2 ${e.kind} ${e.id} has no customer`);
    }
    if (!e.confirmedByUser) out.push(`I6 money entry ${e.id} not confirmed by user`);

    if (e.kind !== "reversal" && e.reversesEntryId !== null) {
      out.push(`I4 non-reversal ${e.id} has reversesEntryId ${e.reversesEntryId}`);
    }

    if (e.kind === "reversal") {
      const found = e.reversesEntryId ? byId.get(e.reversesEntryId) : undefined;
      const orig = found?.entry;
      if (!orig) {
        out.push(`I4 reversal ${e.id} points at a missing entry`);
      } else {
        if (found.idx >= idx) out.push(`I4 reversal ${e.id} appears before ${orig.id}`);
        if (orig.kind === "reversal") out.push(`I4 reversal ${e.id} reverses another reversal`);
        if (e.amountPaise !== -orig.amountPaise) out.push(`I4 reversal ${e.id} does not negate ${orig.id}`);
        if (e.customerId !== orig.customerId) out.push(`I4 reversal ${e.id} is for a different customer`);
        reversalsOf.set(orig.id, (reversalsOf.get(orig.id) ?? 0) + 1);
      }
    }
  }
  for (const [origId, count] of reversalsOf) {
    if (count > 1) out.push(`I4 entry ${origId} reversed ${count} times`);
  }
  return out;
}

/** I5: bill totals add up; each line is taxable + tax, all non-negative safe integers, at least one line. */
export function checkBill(bill: {
  totalPaise: number;
  lines: { taxablePaise: number; taxPaise: number; linePaise: number }[];
}): string[] {
  const out: string[] = [];
  if (bill.lines.length === 0) out.push("I5 bill has no lines");
  if (!Number.isSafeInteger(bill.totalPaise) || bill.totalPaise < 0) {
    out.push(`I5 bill total ${bill.totalPaise} is not a non-negative integer paise value`);
  }
  for (const [i, l] of bill.lines.entries()) {
    if (!Number.isSafeInteger(l.taxablePaise) || l.taxablePaise < 0 ||
        !Number.isSafeInteger(l.taxPaise) || l.taxPaise < 0 ||
        !Number.isSafeInteger(l.linePaise) || l.linePaise < 0) {
      out.push(`I5 line ${i + 1}: amounts must be non-negative integer paise`);
    }
    if (l.linePaise !== l.taxablePaise + l.taxPaise) out.push(`I5 line ${i + 1}: total is not taxable + tax`);
  }
  const sum = bill.lines.reduce((s, l) => s + l.linePaise, 0);
  if (sum !== bill.totalPaise) out.push(`I5 bill total ${bill.totalPaise} differs from line sum ${sum}`);
  return out;
}

/** I7: issued bill numbers are unique and form a gapless sequence per financial year. Format PREFIX/FY/NNNN (NNNN may grow past 9999). */
export function checkBillNumbers(numbers: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const byFy = new Map<string, number[]>();
  const prefixByFy = new Map<string, string>();
  for (const n of numbers) {
    if (seen.has(n)) out.push(`I7 bill number ${n} used twice`);
    seen.add(n);
    const m = /^([A-Z][A-Z0-9]*)\/(\d{4})-(\d{2})\/(\d{4,})$/.exec(n);
    if (!m) {
      out.push(`I7 bill number ${n} has the wrong format`);
      continue;
    }
    const prefix = m[1];
    const startYear = Number(m[2]);
    const endYY = Number(m[3]);
    const rawSeq = m[4];
    const seqNum = Number(rawSeq);
    if (endYY !== (startYear + 1) % 100 || seqNum <= 0 || (seqNum < 10000 ? rawSeq.length !== 4 : rawSeq.startsWith("0"))) {
      out.push(`I7 bill number ${n} has the wrong format`);
      continue;
    }
    const fy = `${m[2]}-${m[3]}`;
    const existingPrefix = prefixByFy.get(fy);
    if (existingPrefix && existingPrefix !== prefix) {
      out.push(`I7 bill number ${n} changes prefix in ${fy} (expected ${existingPrefix})`);
    } else {
      prefixByFy.set(fy, prefix);
    }
    const list = byFy.get(fy) ?? [];
    list.push(seqNum);
    byFy.set(fy, list);
  }
  for (const [fy, list] of byFy) {
    const sorted = [...list].sort((a, b) => a - b);
    sorted.forEach((num, i) => {
      if (num !== i + 1) out.push(`I7 gap in ${fy}: expected ${i + 1}, found ${num}`);
    });
  }
  return out;
}

/** I8: an issued bill's entry is live; a cancelled bill's entry is reversed. Undo of a bill goes through cancellation. */
export function checkBills(
  bills: { id: string; entryId: string; status: "issued" | "cancelled" }[],
  entries: LedgerEntry[],
): string[] {
  const out: string[] = [];
  const byId = new Map(entries.map((e) => [e.id, e]));
  const reversed = new Set(entries.flatMap((e) => (e.kind === "reversal" && e.reversesEntryId ? [e.reversesEntryId] : [])));
  for (const b of bills) {
    const entry = byId.get(b.entryId);
    if (!entry) {
      out.push(`I8 bill ${b.id} has no ledger entry`);
      continue;
    }
    const isReversed = reversed.has(entry.id);
    if (b.status === "issued" && isReversed) out.push(`I8 bill ${b.id} is issued but its entry was reversed`);
    if (b.status === "cancelled" && !isReversed) out.push(`I8 bill ${b.id} is cancelled but its entry is live`);
  }
  return out;
}

/** I9: one ledger state holds one shop. Bill numbers are only unique per shop. */
export function checkSingleShop(shopIds: string[]): string[] {
  return new Set(shopIds).size > 1 ? ["I9 ledger holds more than one shop"] : [];
}
