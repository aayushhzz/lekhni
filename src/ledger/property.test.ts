// K13 §5. Seeded random sequences of ledger operations. After every operation the invariants must hold.
// A failure prints the seed, so it can be replayed exactly.
import { describe, expect, it } from "vitest";
import { computeLine } from "../domain/tax";
import { checkBillNumbers, checkBills, checkLedger, checkSingleShop, type LedgerEntry } from "./invariants";
import { appendEntry, balance, cancelBill, emptyLedger, issueBill, LedgerError, reverseEntry } from "./ledger";
import type { LedgerState, StoredEntry } from "./types";

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 0x100000000;
  };
}

const T = "2026-11-29T10:00:00+05:30";
const CUSTOMERS = ["c1", "c2", "c3"];

/** Independent oracle, written from the rule in K03 §2: cash sales and their reversals never count. */
function expectedBalance(entries: LedgerEntry[], customerId: string): number {
  const byId = new Map(entries.map((e) => [e.id, e]));
  return entries
    .filter((e) => e.customerId === customerId)
    .reduce((sum, e) => {
      if (e.kind === "cash_sale") return sum;
      const orig = e.kind === "reversal" && e.reversesEntryId ? byId.get(e.reversesEntryId) : undefined;
      if (orig?.kind === "cash_sale") return sum;
      return sum + e.amountPaise;
    }, 0);
}

function runSeed(seed: number, ops = 200): string[] {
  const rand = rng(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  let state: LedgerState = emptyLedger();
  let n = 0;
  const id = () => `x${++n}`;
  const failures: string[] = [];

  const FYS: { fy: string; ts: string }[] = [
    { fy: "2026-27", ts: T },
    { fy: "2027-28", ts: "2027-06-15T10:00:00+05:30" },
  ];

  for (let i = 0; i < ops; i++) {
    const prevEntries = state.entries;
    const before = JSON.stringify(state);
    const r = rand();
    try {
      if (r < 0.28) {
        const paise = 100 + Math.floor(rand() * 50000);
        const rate = rand() < 0.5 ? null : pick([0, 5, 12, 18]);
        const computed = computeLine({ qtyBase: 1000, perUnitBase: 1000, unitPricePaise: paise, taxRatePercent: rate, intraState: true });
        const { fy, ts } = pick(FYS);
        state = issueBill(state, {
          shopId: "s1", billId: id(), entryId: id(), prefix: "KB", fy, kind: "credit",
          customerId: pick(CUSTOMERS),
          lines: [{ itemName: "atta", qty: 1, unit: "kg", qtyBase: 1000, perUnitBase: 1000, unitPricePaise: paise, taxRatePercent: rate, taxablePaise: computed.taxablePaise, taxPaise: computed.taxPaise, linePaise: computed.linePaise }],
          totalPaise: computed.linePaise, createdAt: ts, confirmedByUser: true,
        });
      } else if (r < 0.38) {
        const paise = 100 + Math.floor(rand() * 20000);
        const { fy, ts } = pick(FYS);
        state = issueBill(state, {
          shopId: "s1", billId: id(), entryId: id(), prefix: "KB", fy, kind: "cash",
          customerId: rand() < 0.5 ? pick(CUSTOMERS) : null, lines: [{ itemName: "cheeni", qty: 1, unit: "kg", qtyBase: 1000, perUnitBase: 1000, unitPricePaise: paise, taxRatePercent: null, taxablePaise: paise, taxPaise: 0, linePaise: paise }],
          totalPaise: paise, createdAt: ts, confirmedByUser: true,
        });
      } else if (r < 0.52) {
        const e: StoredEntry = {
          id: id(), shopId: "s1", customerId: pick(CUSTOMERS), kind: "payment",
          amountPaise: -(100 + Math.floor(rand() * 20000)), reversesEntryId: null, confirmedByUser: true,
          billId: null, createdAt: T, source: "voice", note: null,
        };
        state = appendEntry(state, e);
      } else if (r < 0.58) {
        const e: StoredEntry = {
          id: id(), shopId: "s1", customerId: pick(CUSTOMERS), kind: "opening_balance",
          amountPaise: (rand() < 0.5 ? 1 : -1) * (100 + Math.floor(rand() * 10000)), reversesEntryId: null, confirmedByUser: true,
          billId: null, createdAt: T, source: "import", note: "opening",
        };
        state = appendEntry(state, e);
      } else if (r < 0.7) {
        const candidates = state.entries.filter((e) => e.kind !== "reversal");
        if (candidates.length) {
          const target = pick(candidates);
          state = reverseEntry(state, { reversalId: id(), entryId: target.id, createdAt: target.createdAt, confirmedByUser: true });
        }
      } else if (r < 0.8) {
        const issued = state.bills.filter((b) => b.status === "issued");
        if (issued.length) {
          const target = pick(issued);
          state = cancelBill(state, { billId: target.id, reversalId: id(), reason: "test", createdAt: target.createdAt, confirmedByUser: true });
        }
      } else {
        // Deliberately bad writes: these must be refused and must leave the state untouched.
        const attempt = rand();
        if (attempt < 0.5 && state.entries.length) {
          reverseEntry(state, { reversalId: id(), entryId: state.entries[0].id, createdAt: T, confirmedByUser: false });
        } else {
          issueBill(state, {
            shopId: "s1", billId: id(), entryId: id(), prefix: "KB", fy: "2026-27", kind: "credit",
            customerId: null, lines: [], totalPaise: 100, createdAt: T, confirmedByUser: true,
          });
        }
      }
    } catch (err) {
      if (!(err instanceof LedgerError)) throw err;
      if (JSON.stringify(state) !== before) failures.push(`seed ${seed} op ${i}: refused write changed state`);
    }

    const violations = [
      ...checkLedger(prevEntries, state.entries),
      ...checkBillNumbers(state.bills.map((b) => b.number)),
      ...checkBills(state.bills, state.entries),
      ...checkSingleShop([...state.entries.map((e) => e.shopId), ...state.bills.map((b) => b.shopId)]),
    ];
    if (violations.length) failures.push(`seed ${seed} op ${i}: ${violations.join("; ")}`);
    for (const c of CUSTOMERS) {
      if (balance(state, c) !== expectedBalance(state.entries, c)) failures.push(`seed ${seed} op ${i}: balance drift for ${c}`);
    }
    if (failures.length) break;
  }
  return failures;
}

describe("property: random ledger sequences keep every invariant", () => {
  for (const seed of [1, 7, 42, 1234, 99991]) {
    it(`seed ${seed}, 200 operations`, () => {
      expect(runSeed(seed)).toEqual([]);
    });
  }
});
