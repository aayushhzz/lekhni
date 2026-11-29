// K14 §2 through the engine: a shop's MRP sale totals MRP × qty and the saved bill passes the ledger's tax check (L5).
import { describe, expect, it } from "vitest";
import { handle, newSession } from "./engine";
import type { Item, Shop } from "./types";
import { ctxAt } from "../ui/state";

const shop: Shop = { id: "shop-mrp", prefix: "INV", taxStatus: "regular" };
const atta: Item = { name: "atta", aliases: [], unit: "kg", taxRatePercent: 5, defaultPaise: 4500, hsn: "1101" };
let n = 0;
const ctx = (ms: number) => ctxAt(Date.UTC(2026, 10, 29, 4, 30) + ms, () => `id-${n++}`);

describe("MRP-inclusive sale", () => {
  it("reads back MRP × qty, not MRP plus tax, and saves a bill that checks out", () => {
    const start = newSession(shop, [], [atta], "hinglish");
    const asked = handle(start, "2 kg atta", ctx(1));
    const saved = handle(asked.session, "haan", ctx(2));
    expect(saved.outcome).toBe("saved");
    const bill = saved.session.ledger.bills[0];
    expect(bill.lines[0].linePaise).toBe(9000);
    expect(bill.lines[0].priceIncludesTax).toBe(true);
    expect(bill.lines[0].taxablePaise + bill.lines[0].taxPaise).toBe(9000);
    expect(bill.totalPaise).toBe(9000);
  });
});
