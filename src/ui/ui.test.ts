// K08. Checks for the UI's pure logic: storage, clock, paise parsing, day summary and the labels table.
import { describe, expect, it } from "vitest";
import { handle, newSession } from "../engine/engine";
import type { Ctx, Item, Shop } from "../engine/types";
import { LABELS } from "./labels";
import { ctxAt, daySummary, loadSaved, parseRupeesToPaise, parseTaxPercent, saveState, STORAGE_KEY, type KeyValueStore } from "./state";
import { appendEntry, reverseEntry } from "../ledger/ledger";

const memStore = (): KeyValueStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

const shop: Shop = { id: "shop-1", prefix: "INV", taxStatus: "unregistered" };
const atta: Item = { name: "atta", aliases: [], unit: "kg", taxRatePercent: null, defaultPaise: 4000 };

function ctx(n: number): Ctx {
  let i = 0;
  return ctxAt(Date.UTC(2026, 10, 29, 4, 30) + n, () => `id-${n}-${i++}`);
}

describe("labels", () => {
  it("every control label exists in Hindi, Hinglish and English", () => {
    for (const [key, v] of Object.entries(LABELS)) {
      expect(v.hi, key).not.toBe("");
      expect(v.hinglish, key).not.toBe("");
      expect(v.en, key).not.toBe("");
    }
  });
});

describe("storage", () => {
  it("starts fresh when nothing is saved or the JSON is broken", () => {
    expect(loadSaved(null)).toEqual({ session: null, profile: null });
    const s = memStore();
    s.data.set(STORAGE_KEY, "{not json");
    expect(loadSaved(s)).toEqual({ session: null, profile: null });
  });

  it("reports failure instead of throwing when storage is blocked", () => {
    const blocked: KeyValueStore = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
    expect(saveState(blocked, { session: null, profile: null })).toBe(false);
  });
});

describe("clock and money input", () => {
  it("builds an IST timestamp and a day key", () => {
    const c = ctxAt(Date.UTC(2026, 10, 29, 4, 30), () => "x");
    expect(c.now).toBe("2026-11-29T10:00:00+05:30");
  });

  it("turns rupees into integer paise without floats", () => {
    expect(parseRupeesToPaise("100")).toBe(10000);
    expect(parseRupeesToPaise("12.5")).toBe(1250);
    expect(parseRupeesToPaise("0.07")).toBe(7);
    expect(parseRupeesToPaise("1.234")).toBeNull();
    expect(parseRupeesToPaise("abc")).toBeNull();
  });

  it("accepts a blank tax rate as not set, and refuses out-of-range rates", () => {
    expect(parseTaxPercent("")).toBeNull();
    expect(parseTaxPercent("5")).toBe(5);
    expect(parseTaxPercent("150")).toBeUndefined();
  });
});

describe("today's summary follows the engine's read-back and save", () => {
  it("counts a confirmed cash sale and nets out nothing else", () => {
    const start = newSession(shop, [], [atta], "hinglish");
    const c1 = ctx(1);
    const asked = handle(start, "2 kg atta 100 rupaye", c1);
    expect(asked.outcome).toBe("readback");
    const saved = handle(asked.session, "haan", ctx(2));
    expect(saved.outcome).toBe("saved");
    const day = daySummary(saved.session.ledger, "2026-11-29");
    expect(day.cashSalesPaise).toBe(10000);
    expect(day.net).toBe(10000);
    expect(day.billCount).toBe(1);
  });

  it("nets out reversed payments to zero instead of double-counting them", () => {
    const start = newSession(shop, [{ id: "c1", name: "Sharma", phoneLast4: null, lastVisit: null }], [atta], "hinglish");
    const ts = "2026-11-29T10:00:00+05:30";
    let ledger = appendEntry(start.ledger, {
      id: "p1", shopId: shop.id, customerId: "c1", kind: "payment", amountPaise: -5000,
      reversesEntryId: null, confirmedByUser: true, billId: null, createdAt: ts, source: "text", note: null,
    });
    expect(daySummary(ledger, "2026-11-29").paymentsPaise).toBe(5000);
    ledger = reverseEntry(ledger, { reversalId: "r1", entryId: "p1", createdAt: ts, confirmedByUser: true });
    expect(daySummary(ledger, "2026-11-29").paymentsPaise).toBe(0);
  });
});
