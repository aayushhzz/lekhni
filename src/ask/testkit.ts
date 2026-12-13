// Shared fixture for K20 tests and the ask eval. Dates are IST. NOW is Wed 16 Dec 2026.
import { appendEntry, emptyLedger } from "../ledger/ledger";
import type { Bill, LedgerState } from "../ledger/types";
import type { Customer, Item } from "../engine/types";

export const NOW = "2026-12-16T10:00:00+05:30";

export const CUSTOMERS: Customer[] = [
  { id: "c-ramesh", name: "Ramesh Sharma", phoneLast4: "1111", lastVisit: null },
  { id: "c-suresh", name: "Suresh Sharma", phoneLast4: "2222", lastVisit: null },
  { id: "c-mohan", name: "Mohan Lal", phoneLast4: null, lastVisit: null },
  { id: "c-geeta", name: "Geeta", phoneLast4: null, lastVisit: null },
  { id: "c-gita-hi", name: "गीता देवी", phoneLast4: null, lastVisit: null },
];

export const ITEMS: Item[] = [{ name: "Atta", aliases: [], unit: "kg", taxRatePercent: 0, defaultPaise: null }];

const at = (day: string) => `${day}T10:00:00+05:30`;

/** Base ledger. Balances: Mohan 300.00, Ramesh 300.00, Geeta 60.00, Suresh 0. Yesterday's Atta bill is 45.00. */
export function fixtureLedger(): LedgerState {
  let s = emptyLedger();
  const add = (id: string, customerId: string | null, kind: "credit_sale" | "cash_sale" | "payment", amountPaise: number, day: string, reversesEntryId: string | null = null) => {
    s = appendEntry(s, {
      id, shopId: "shop1", customerId, kind, amountPaise, reversesEntryId, confirmedByUser: true,
      billId: null, createdAt: at(day), source: "text", note: null,
    });
  };
  add("e1", "c-ramesh", "credit_sale", 50_000, "2026-12-15");
  add("e2", "c-mohan", "credit_sale", 30_000, "2026-12-10");
  add("e3", "c-ramesh", "payment", -20_000, "2026-12-16");
  add("e4", null, "cash_sale", 15_000, "2026-12-16");
  add("e5", "c-geeta", "credit_sale", 10_000, "2026-12-02");
  add("e6", "c-geeta", "payment", -4_000, "2026-12-09");
  add("e7", null, "cash_sale", 4_500, "2026-12-15");
  const bill: Bill = {
    id: "b1", shopId: "shop1", fy: "2026-27", number: "KH/2026-27/0001", customerId: null, entryId: "e7", status: "issued",
    cancelReason: null, createdAt: at("2026-12-15"), totalPaise: 4_500,
    lines: [{
      itemName: "Atta", qty: 1, unit: "kg", qtyBase: 1000, perUnitBase: 1000, unitPricePaise: 4_500,
      taxRatePercent: 0, taxablePaise: 4_500, taxPaise: 0, linePaise: 4_500,
    }],
  };
  return { ...s, bills: [bill] };
}

export const fixtureInput = (state: LedgerState = fixtureLedger()) => ({
  state,
  customers: CUSTOMERS,
  items: ITEMS,
  now: NOW,
});
