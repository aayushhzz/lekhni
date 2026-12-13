// Regression (pilot sim finding 3): a payment said while a sale is waiting for its amount
// must be a payment for the customer named, not an amount answer to the open sale question.
import { describe, expect, it } from "vitest";
import { handle, newSession } from "./engine";
import type { Ctx, Customer, Item, Shop } from "./types";

const customers: Customer[] = [
  { id: "c-ramesh", name: "Ramesh", phoneLast4: null, lastVisit: null },
  { id: "c-priya", name: "Priya", phoneLast4: null, lastVisit: null },
];
const items: Item[] = [{ name: "chawal", aliases: [], unit: "kg", taxRatePercent: null, defaultPaise: null }];
const shop: Shop = { id: "shop-1", prefix: "LKH" };

function at(iso: string, n = 0): Ctx {
  return { now: iso, nowMs: Date.parse(iso), newId: () => `id-${n + 1}` };
}

describe("a complete payment is not an amount answer to an open sale question", () => {
  it("Priya's payment is recorded for Priya, and Ramesh's sale is not saved", () => {
    let s = newSession(shop, customers, items);
    const t1 = handle(s, "Ramesh ji ko 3 kilo chawal, udhaar", at("2026-12-13T19:10:00+05:30"));
    expect(t1.outcome).toBe("asked");
    expect(t1.session.pending?.kind).toBe("ask_amount");

    // Same counter, a minute later: the payment is a new command, so the open amount question is dropped.
    const t2 = handle(t1.session, "Priya ne 200 rupaye diye", at("2026-12-13T19:11:00+05:30", 10));
    expect(t2.outcome).toBe("readback");
    expect(t2.readbackTotalPaise).toBe(20000);

    const t3 = handle(t2.session, "haan", at("2026-12-13T19:11:05+05:30", 20));
    expect(t3.outcome).toBe("saved");
    const entries = t3.session.ledger.entries;
    expect(entries.filter((e) => e.kind === "credit_sale")).toEqual([]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: "payment", customerId: "c-priya", amountPaise: -20000 });
    expect(t3.session.pending).toBeNull();
  });

  it("a bare amount still answers the open amount question", () => {
    let s = newSession(shop, customers, items);
    s = handle(s, "Ramesh ji ko 3 kilo chawal, udhaar", at("2026-12-13T19:10:00+05:30")).session;
    const t = handle(s, "200 rupaye", at("2026-12-13T19:10:30+05:30", 10));
    expect(t.outcome).toBe("readback");
    expect(t.readbackTotalPaise).toBe(20000);
    const saved = handle(t.session, "haan", at("2026-12-13T19:10:35+05:30", 20));
    expect(saved.session.ledger.entries[0]).toMatchObject({ kind: "credit_sale", customerId: "c-ramesh", amountPaise: 20000 });
  });
});
