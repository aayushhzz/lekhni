import { describe, expect, it } from "vitest";
import {
  checkLog,
  checkPriceRecords,
  computeMeasures,
  decideExit,
  dayIndex,
  formatMeasures,
  mismatchState,
  piiFindings,
  rupeesToPaise,
  validateExport,
  validateRecord,
} from "../../scripts/pilot/lib.mjs";

const START = "2026-12-07";
const dayStr = (i: number) => new Date(Date.parse(START) + i * 86_400_000).toISOString().slice(0, 10);

type Entry = Record<string, unknown>;
const entry = (shop: string, n: number, kind: string, day: number, extra: Entry = {}): Entry => ({
  id: `${shop}-${n}`,
  customerId: null,
  kind,
  amountPaise: 5000,
  createdAt: `${dayStr(day)}T04:30:00.000Z`, // 10:00 IST
  source: "voice",
  reversesEntryId: null,
  confirmedByUser: true,
  ...extra,
});

/** spec: shop code -> { dayIndex: number of cash sales that day } */
function fakeExport(spec: Record<string, Record<number, number>>, extraEntries: Record<string, Entry[]> = {}) {
  return {
    format: "lekhni-pilot-export",
    version: 1,
    pilotStart: START,
    shops: Object.entries(spec).map(([shopCode, days]) => {
      const entries: Entry[] = [];
      for (const [d, count] of Object.entries(days)) {
        for (let i = 0; i < count; i++) entries.push(entry(shopCode, entries.length + 1, "cash_sale", Number(d)));
      }
      return { shopCode, entries: [...entries, ...(extraEntries[shopCode] ?? [])] };
    }),
  };
}

/** Ten shops in week 4 (days 21-27): S01-S07 daily users, S08 active on 4 days, S09 one sale, S10 idle. */
function tenShops(overrides: Record<string, Record<number, number>> = {}) {
  const daily = (days: number[]) => Object.fromEntries(days.map((d) => [d, 5]));
  const base: Record<string, Record<number, number>> = {};
  for (let i = 1; i <= 7; i++) base[`S0${i}`] = daily([21, 22, 23, 24, 25]);
  base.S08 = daily([21, 22, 23, 24]);
  base.S09 = { 21: 1 };
  base.S10 = {};
  return fakeExport({ ...base, ...overrides });
}

describe("money and time", () => {
  it("converts rupees to integer paise without floats", () => {
    expect(rupeesToPaise("1234.5")).toBe(123450);
    expect(rupeesToPaise("100")).toBe(10000);
    expect(rupeesToPaise("0.05")).toBe(5);
    expect(rupeesToPaise("12.345")).toBeNull();
    expect(rupeesToPaise("-5")).toBeNull();
    expect(rupeesToPaise("abc")).toBeNull();
  });

  it("counts shop days in IST, not UTC", () => {
    // 19:00 UTC on 7 Dec is 00:30 IST on 8 Dec, so it is day 1.
    expect(dayIndex(START, "2026-12-07T19:00:00.000Z")).toBe(1);
    expect(dayIndex(START, "2026-12-07T18:00:00.000Z")).toBe(0);
  });
});

describe("export validation (pilot export format)", () => {
  it("accepts a clean fake export", () => {
    expect(validateExport(tenShops())).toEqual([]);
  });
  it("rejects float amounts", () => {
    const doc = tenShops();
    (doc.shops[0].entries[0] as Entry).amountPaise = 12.5;
    expect(validateExport(doc).join(" ")).toMatch(/integer number of paise/);
  });
  it("rejects personal fields such as a customer name or phone", () => {
    const doc = tenShops();
    (doc.shops[0].entries[0] as Entry).customerName = "Sharma ji";
    expect(validateExport(doc).join(" ")).toMatch(/"customerName" is not allowed/);
  });
  it("rejects a shop identified by a name instead of an opaque code", () => {
    const doc = tenShops();
    doc.shops[0].shopCode = "Sharma Kirana";
    expect(validateExport(doc).join(" ")).toMatch(/opaque code/);
  });
  it("rejects an entry that was not confirmed by the user (I6)", () => {
    const doc = tenShops();
    (doc.shops[0].entries[0] as Entry).confirmedByUser = false;
    expect(validateExport(doc).join(" ")).toMatch(/not confirmed/);
  });
});

describe("weekly measures (K12 §3)", () => {
  it("counts seven daily-user shops in week 4 as a pass", () => {
    const r = computeMeasures({ exportDoc: tenShops(), records: [], week: 4 });
    expect(r.totals.dailyUserShops).toBe(7);
    expect(r.totals.activeShops).toBe(9);
    expect(r.rows[0].status).toBe("PASS");
  });

  it("fails the daily-use target with six daily-user shops", () => {
    const r = computeMeasures({ exportDoc: tenShops({ S07: { 21: 5, 22: 5, 23: 5, 24: 5 } }), records: [], week: 4 });
    expect(r.totals.dailyUserShops).toBe(6);
    expect(r.rows[0].status).toBe("FAIL");
  });

  it("only judges targets at week 4; earlier weeks are TRACK", () => {
    const r = computeMeasures({ exportDoc: tenShops(), records: [], week: 3 });
    expect(r.rows.filter((x) => x.status !== "INFO").every((x) => x.status === "TRACK")).toBe(true);
  });

  it("reversals must be strictly under 2% of sales", () => {
    const sales100 = Array.from({ length: 100 }, (_, i) => entry("S01", i + 1, "cash_sale", 21));
    const rev = (i: number, target: string) => entry("S01", 200 + i, "reversal", 21, { reversesEntryId: target });
    const one = fakeExport({ S01: {} }, { S01: [...sales100, rev(1, "S01-1")] });
    const two = fakeExport({ S01: {} }, { S01: [...sales100, rev(1, "S01-1"), rev(2, "S01-2")] });
    const pct = (doc: ReturnType<typeof fakeExport>) =>
      computeMeasures({ exportDoc: doc, records: [], week: 4 }).rows.find((r) => r.measure.startsWith("Entries reversed"));
    expect(pct(one)?.status).toBe("PASS"); // 1 of 100
    expect(pct(two)?.status).toBe("FAIL"); // 2 of 100 is not under 2%
  });
});

describe("sale tests (time and parser)", () => {
  const test = (mode: string, seconds: number, parserCorrect: boolean) => ({
    type: "sale_test",
    at: "2026-12-28T10:00:00.000Z",
    shopCode: "S01",
    week: 4,
    mode,
    seconds,
    parserCorrect,
    readbackChanged: false,
  });

  it("median voice time under 15 s passes", () => {
    const records = [test("voice", 10, true), test("voice", 14, true), test("voice", 30, true)];
    const r = computeMeasures({ exportDoc: tenShops(), records, week: 4 });
    expect(r.rows[1].actual).toBe("14 s");
    expect(r.rows[1].status).toBe("PASS");
  });

  it("median typing time of 45 s fails the 30 s target", () => {
    const r = computeMeasures({ exportDoc: tenShops(), records: [test("typing", 40, true), test("typing", 50, true)], week: 4 });
    expect(r.rows[2].status).toBe("FAIL");
  });

  it("parser pass rate of 90% passes, 80% fails", () => {
    const nine = [...Array(9)].map(() => test("voice", 10, true)).concat([test("voice", 10, false)]);
    const eight = [...Array(8)].map(() => test("voice", 10, true)).concat([test("voice", 10, false), test("voice", 10, false)]);
    expect(computeMeasures({ exportDoc: tenShops(), records: nine, week: 4 }).rows[3].status).toBe("PASS");
    expect(computeMeasures({ exportDoc: tenShops(), records: eight, week: 4 }).rows[3].status).toBe("FAIL");
  });
});

describe("paper-book mismatch (K12 §1: zero unexplained rupees by week 4)", () => {
  const mm = { type: "mismatch", at: "2026-12-14T10:00:00.000Z", shopCode: "S02", week: 2, id: "mm-001", paperPaise: 120000, appPaise: 119950 };
  const res = (cause: string, week = 3) => ({ type: "mismatch_resolution", at: "2026-12-21T10:00:00.000Z", shopCode: "S02", week, resolves: "mm-001", cause });

  it("an open 50 paise difference is unexplained", () => {
    expect(mismatchState([mm], 4)).toEqual({ count: 1, unexplainedCount: 1, unexplainedPaise: 50 });
    expect(computeMeasures({ exportDoc: tenShops(), records: [mm], week: 4 }).rows[5].status).toBe("FAIL");
  });

  it("a known cause explains it, and the row passes", () => {
    expect(mismatchState([mm, res("timing_cutoff")], 4).unexplainedPaise).toBe(0);
    expect(computeMeasures({ exportDoc: tenShops(), records: [mm, res("timing_cutoff")], week: 4 }).rows[5].status).toBe("PASS");
  });

  it("the latest resolution wins: unknown reopens it", () => {
    expect(mismatchState([mm, res("timing_cutoff"), res("unknown")], 4).unexplainedPaise).toBe(50);
  });

  it("a resolution in week 5 does not count by week 4", () => {
    expect(mismatchState([mm, res("timing_cutoff", 5)], 4).unexplainedPaise).toBe(50);
  });

  it("no mismatch records gives NO DATA, not a pass", () => {
    expect(computeMeasures({ exportDoc: tenShops(), records: [], week: 4 }).rows[5].status).toBe("NO DATA");
  });

  it("validates amounts as whole paise and resolutions point at earlier mismatches", () => {
    expect(validateRecord({ ...mm, paperPaise: 1200.5 }).join(" ")).toMatch(/whole number of paise/);
    expect(checkLog([res("timing_cutoff")]).join(" ")).toMatch(/not an earlier mismatch/);
    expect(checkLog([mm, res("timing_cutoff")])).toEqual([]);
  });
});

describe("exit review (K12 §7)", () => {
  const exit = { dailyUserShops: 7, unexplainedPaise: 0, payingShops: 3, priceRecorded: 10 };
  it("Go when all three rules hold", () => {
    expect(decideExit(exit).decision).toBe("GO");
  });
  it("Keep when a Go rule fails but the Stop band does not hold", () => {
    expect(decideExit({ ...exit, payingShops: 2 }).decision).toBe("KEEP");
    expect(decideExit({ ...exit, unexplainedPaise: 50 }).decision).toBe("KEEP");
  });
  it("Stop only in the proposed band: few daily shops and almost no payers", () => {
    expect(decideExit({ dailyUserShops: 2, unexplainedPaise: 500, payingShops: 0, priceRecorded: 10 }).decision).toBe("STOP");
  });
  it("Incomplete with no price-test records", () => {
    expect(decideExit({ ...exit, priceRecorded: 0 }).decision).toBe("INCOMPLETE");
  });
});

describe("price test (K12 §4)", () => {
  const price = (shopCode: string, choice: string, paid: boolean, extra: Record<string, unknown> = {}) => ({
    type: "price",
    at: "2026-12-16T10:00:00.000Z",
    shopCode,
    week: 3,
    choice,
    paid,
    reason: "fair",
    ...extra,
  });

  it("accepts a valid set and counts willing and paying shops", () => {
    const r = checkPriceRecords([price("S01", "pay99", true), price("S02", "pay199", false), price("S03", "free50", false)]);
    expect(r.problems).toEqual([]);
    expect(r.summary).toMatchObject({ shops: 3, willing: 2, paying: 1 });
  });

  it("a free-plan shop cannot be paying", () => {
    expect(checkPriceRecords([price("S01", "free50", true)]).problems.join(" ")).toMatch(/free plan cannot have paid/);
  });

  it("rejects a second price record for the same shop, and a week 2 record", () => {
    expect(checkPriceRecords([price("S01", "pay99", true), price("S01", "free50", false)]).problems.join(" ")).toMatch(/already recorded/);
    expect(checkPriceRecords([price("S01", "pay99", true, { week: 2 })]).problems.join(" ")).toMatch(/week 3 or 4/);
  });

  it("rejects an unknown reason", () => {
    expect(checkPriceRecords([price("S01", "pay99", true, { reason: "Sharma ji ne bola" })]).problems.length).toBeGreaterThan(0);
  });
});

describe("personal data guard", () => {
  it("flags a phone number and an email in free text", () => {
    expect(piiFindings("call 98765 43210")).toEqual(["looks like a phone number"]);
    expect(piiFindings("mail a@b.com")).toEqual(["looks like an email address"]);
    expect(piiFindings("Voice ne 'do kilo atta' galat suna")).toEqual([]);
  });

  it("refuses a support request with a phone number", () => {
    const problems = validateRecord({
      type: "support",
      at: "2026-12-10T10:00:00.000Z",
      shopCode: "S01",
      week: 1,
      area: "voice",
      question: "customer 9876543210 ka khata",
    });
    expect(problems.join(" ")).toMatch(/phone number/);
  });

  it("refuses any field outside the schema, such as a shop name or customer name", () => {
    const problems = validateRecord({
      type: "support",
      at: "2026-12-10T10:00:00.000Z",
      shopCode: "S01",
      week: 1,
      area: "voice",
      question: "x",
      shopName: "Sharma General Store",
    });
    expect(problems.join(" ")).toMatch(/"shopName" is not allowed/);
  });

  it("refuses a shop identified by name", () => {
    const problems = validateRecord({
      type: "support",
      at: "2026-12-10T10:00:00.000Z",
      shopCode: "Sharma",
      week: 1,
      area: "other",
      question: "x",
    });
    expect(problems.join(" ")).toMatch(/opaque code/);
  });
});

describe("formatting", () => {
  it("prints a markdown table with one row per measure and a per-shop table", () => {
    const text = formatMeasures(computeMeasures({ exportDoc: tenShops(), records: [], week: 4 }));
    expect(text).toContain("| Shops with at least 5 entries on 5 of 7 days | 7 of 10 | 7 of 10 | PASS |");
    expect(text).toContain("| S08 | 4 | no | yes | 20 | 0 |");
  });
});
