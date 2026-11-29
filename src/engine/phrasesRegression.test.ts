// Brand-new unseen phrases targeting the 7 failure families caught in phrases100.test.ts.
import { describe, expect, it } from "vitest";
import { parse } from "../parser/parse";
import { handle, newSession } from "./engine";
import type { Ctx, Customer, Item, Session, Shop } from "./types";

const SHOP: Shop = { id: "shop-1", prefix: "SK", taxStatus: "unregistered" };
const CUSTOMERS: Customer[] = [
  { id: "c-sharma", name: "Sharma ji", phoneLast4: "4412", lastVisit: "2026-11-28" },
  { id: "c-ramesh", name: "Ramesh Kumar", phoneLast4: "8810", lastVisit: "2026-11-27" },
  { id: "c-priya", name: "Priya", phoneLast4: "2219", lastVisit: "2026-11-26" },
  { id: "c-verma", name: "Verma ji", phoneLast4: "9031", lastVisit: "2026-11-25" },
  { id: "c-sunita", name: "Sunita Devi", phoneLast4: "3311", lastVisit: "2026-11-24" },
];
const ITEMS: Item[] = [
  { name: "atta", aliases: ["aata", "आटा"], unit: "kg", taxRatePercent: null, defaultPaise: 4200 },
  { name: "cheeni", aliases: ["chini", "sugar", "चीनी"], unit: "kg", taxRatePercent: null, defaultPaise: 4500 },
  { name: "chawal", aliases: ["rice", "चावल"], unit: "kg", taxRatePercent: null, defaultPaise: 6000 },
  { name: "daal", aliases: ["dal", "दाल"], unit: "kg", taxRatePercent: null, defaultPaise: 13000 },
  { name: "namak", aliases: ["salt", "नमक"], unit: "pkt", taxRatePercent: null, defaultPaise: 2500 },
  { name: "biscuit", aliases: ["बिस्किट"], unit: "pkt", taxRatePercent: null, defaultPaise: 2000 },
  { name: "sabun", aliases: ["soap", "साबुन"], unit: "pcs", taxRatePercent: null, defaultPaise: 3500 },
  { name: "maggi", aliases: ["मैगी"], unit: "pkt", taxRatePercent: null, defaultPaise: 1400 },
];

function mkCtx(): Ctx {
  let n = 0;
  return {
    now: "2026-11-29T12:00:00+05:30",
    nowMs: Date.UTC(2026, 10, 29, 6, 30),
    newId: () => `id-${++n}`,
  };
}

function seeded(): Session {
  const ctx = mkCtx();
  let s = newSession(SHOP, CUSTOMERS, ITEMS, "hinglish");
  s = handle(s, "Verma ji ko 2 kg chawal 120 rupaye udhaar", ctx).session;
  s = handle(s, "haan", ctx).session;
  return s;
}

describe("40 new unseen phrases on previous failure families", () => {
  // Family 1 & 2: Whisper phonetics + countable items + auxiliary 'do'
  const creditCases: [string, number][] = [
    ["Verma ji ko 5 biscuit 100 rupaye udhaar likh do", 10000],
    ["Sunita ko 3 maggi 42 rupaye udhaar kar do", 4200],
    ["Ramesh ko 4 namak 100 rupe baki likh do", 10000],
    ["Priya ko do kilo chini nabbe rupe udaahar.", 9000],
    ["Sharma ji ko 6 sabun 210 rupay udhaar chada do", 21000],
    ["Verma ji ko ek kilo dal ek sau tees rupe baki", 13000],
    ["Ramesh ko 2 biscuit 40 rs udhaar daal do", 4000],
    ["Sunita ko 3 sabun 105 rupaye udhari likh do", 10500],
  ];

  it.each(creditCases.map((c, i) => [i + 1, ...c] as const))(
    "#%i credit/countable/aux-do: %s",
    (_i, phrase, expectedPaise) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("sale");
      if (cmd.intent === "sale") {
        expect(cmd.credit).toBe(true);
        expect(cmd.amountPaise).toBe(expectedPaise);
      }
    },
  );

  // Family 2b: Cash countable items
  const cashCases: [string, number][] = [
    ["5 maggi 70 rs cash", 7000],
    ["2 sabun 70 rupe nakad", 7000],
    ["4 biscuit 80 rupay nagad", 8000],
    ["Priya ko 3 namak 75 rupaye cash de do", 7500],
  ];

  it.each(cashCases.map((c, i) => [i + 9, ...c] as const))(
    "#%i cash countable: %s",
    (_i, phrase, expectedPaise) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("sale");
      if (cmd.intent === "sale") {
        expect(cmd.credit).toBe(false);
        expect(cmd.amountPaise).toBe(expectedPaise);
      }
    },
  );

  // Family 3: Payment phrasing variants
  const paymentCases: [string, number][] = [
    ["Verma ji paid 350 rs", 35000],
    ["Priya se 90 rupe mile", 9000],
    ["Sharma ji ne 250 rupaye jama kar diye", 25000],
    ["Sunita ne 400 rupaye UPI se bheje", 40000],
    ["Ramesh ne 150 rupaye vasooli diye", 15000],
    ["प्रिया से 60 रुपये मिले", 6000],
    ["वर्मा जी ने 200 रुपये जमा किए", 20000],
    ["Sunita ne 300 rs wapas kar diye", 30000],
  ];

  it.each(paymentCases.map((c, i) => [i + 13, ...c] as const))(
    "#%i payment variant: %s",
    (_i, phrase, expectedPaise) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("payment");
      if (cmd.intent === "payment") {
        expect(cmd.amountPaise).toBe(expectedPaise);
      }
    },
  );

  // Family 4: Customer balance / khata queries
  const balanceCases: string[] = [
    "Verma ji ka khata dikhao",
    "Sunita ka udhaar kitna baki hai",
    "Priya bakaya",
    "Sharma ji khata",
    "वर्मा जी का खाता बताओ",
    "सुनीता का उधार कितना है",
    "Ramesh ka total baaki bata do",
    "Priya ka hisab bata do",
  ];

  it.each(balanceCases.map((p, i) => [i + 21, p] as const))(
    "#%i balance variant: %s",
    (_i, phrase) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("query_balance");
      expect(handle(seeded(), phrase, mkCtx()).outcome).toBe("info");
    },
  );

  // Family 5: Owed list variants
  const owedCases: string[] = [
    "kis kis ka paisa baaki hai",
    "sabka khata batao",
    "sabhi grahak ka udhaar",
    "किस किस का उधार बाकी है",
    "सबका बकाया बताओ",
  ];

  it.each(owedCases.map((p, i) => [i + 29, p] as const))(
    "#%i owed variant: %s",
    (_i, phrase) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("query_owed_list");
      expect(handle(seeded(), phrase, mkCtx()).outcome).toBe("info");
    },
  );

  // Family 6: Daily total variants
  const dailyCases: string[] = [
    "आज कितनी बिक्री हुई",
    "आज का कुल हिसाब",
    "aaj ki total bikri bata do",
    "आज कितना बिका",
    "aaj ka hisab kitna hua",
  ];

  it.each(dailyCases.map((p, i) => [i + 34, p] as const))(
    "#%i daily total variant: %s",
    (_i, phrase) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("query_daily_total");
      expect(handle(seeded(), phrase, mkCtx()).outcome).toBe("info");
    },
  );

  // Family 7: Undo / cancel variants
  const undoCases: string[] = [
    "पिछली एंट्री कैंसल करो",
    "आखिरी एंट्री रद्द करो",
  ];

  it.each(undoCases.map((p, i) => [i + 39, p] as const))(
    "#%i undo variant: %s",
    (_i, phrase) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("undo");
      expect(handle(seeded(), phrase, mkCtx()).outcome).toBe("readback");
    },
  );
});
