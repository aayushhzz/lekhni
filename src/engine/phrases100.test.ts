// 100-phrase stress test across khata, udhaar, cash, payments, balances, daily totals, undo, and voice navigation.
import { describe, expect, it } from "vitest";
import { parseVoiceControl } from "../ai/voiceNav";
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
  { name: "tel", aliases: ["oil", "तेल", "sarso tel"], unit: "l", taxRatePercent: null, defaultPaise: 15000 },
  { name: "doodh", aliases: ["milk", "दूध"], unit: "l", taxRatePercent: null, defaultPaise: 6400 },
  { name: "daal", aliases: ["dal", "दाल"], unit: "kg", taxRatePercent: null, defaultPaise: 13000 },
  { name: "namak", aliases: ["salt", "नमक"], unit: "pkt", taxRatePercent: null, defaultPaise: 2500 },
  { name: "chai", aliases: ["chai patti", "tea", "चाय"], unit: "pkt", taxRatePercent: null, defaultPaise: 11000 },
  { name: "biscuit", aliases: ["बिस्किट"], unit: "pkt", taxRatePercent: null, defaultPaise: 2000 },
  { name: "sabun", aliases: ["soap", "साबुन"], unit: "pcs", taxRatePercent: null, defaultPaise: 3500 },
];

function mkCtx(): Ctx {
  let n = 0;
  return {
    now: "2026-11-29T12:00:00+05:30",
    nowMs: Date.UTC(2026, 10, 29, 6, 30),
    newId: () => `id-${++n}`,
  };
}

function seededSession(): Session {
  const ctx = mkCtx();
  let s = newSession(SHOP, CUSTOMERS, ITEMS, "hinglish");
  // Seed one confirmed credit sale so undo, owed, and balance flows have real ledger data.
  s = handle(s, "Sharma ji ko 2 kg atta 84 rupaye udhaar", ctx).session;
  s = handle(s, "haan", ctx).session;
  return s;
}

describe("100 khata, udhaar & Lekhni app flow phrases", () => {
  // 1–25: Credit sales (udhaar / khata / baaki)
  const creditSalePhrases: [string, string, number | null][] = [
    ["Sharma ji ko 2 kg atta 84 rupaye udhaar", "Sharma ji", 8400],
    ["Sharma ji ko do kilo aata saath rupe udaahar.", "Sharma ji", 6000],
    ["Ramesh ko 1 kg cheeni 45 rupaye udhar", "Ramesh", 4500],
    ["Priya ko aadha kilo daal 65 rupaye udhaar", "Priya", 6500],
    ["Verma ji ko dedh kilo chawal 90 rupaye baaki", "Verma ji", 9000],
    ["Sunita ko 2 litre doodh 128 rupaye udhaar", "Sunita", 12800],
    ["Sharma ji ko 1 litre tel 150 rupaye udhari", "Sharma ji", 15000],
    ["Ramesh ko 2 packet namak 50 rupaye credit", "Ramesh", 5000],
    ["Priya ko 3 biscuit 60 rupaye udhaar likh do", "Priya", 6000],
    ["Verma ji ko 2.5 kg atta 105 rupaye udhaar", "Verma ji", 10500],
    ["शर्मा जी को 2 किलो आटा 84 रुपये उधार", "शर्मा जी", 8400],
    ["रमेश को एक किलो चीनी 45 रुपये बाकी", "रमेश", 4500],
    ["प्रिया को आधा लीटर दूध 32 रुपये उधार", "प्रिया", 3200],
    ["Sharma ji ko 500 gram cheeni 23 rupaye udhaar", "Sharma ji", 2300],
    ["Ramesh ko teen kilo chawal 180 rupaye udhaar", "Ramesh", 18000],
    ["Verma ji ko ek packet chai 110 rupaye udhaar", "Verma ji", 11000],
    ["Sunita ko 4 sabun 140 rupaye udhaar", "Sunita", 14000],
    ["Sharma ji ko dhai kilo atta 105 rupaye udhaar", "Sharma ji", 10500],
    ["Ramesh ko 1 kg daal 130 rs udhar", "Ramesh", 13000],
    ["Priya ko 2 kg chawal 120 rupees credit", "Priya", 12000],
    ["Sharma ji ko 1 kg cheeni 45 rupay baki", "Sharma ji", 4500],
    ["Verma ji ko 250 gram chai 55 rupaye udhaar", "Verma ji", 5500],
    ["Sunita ko 1.5 litre tel 225 rupaye udhaar", "Sunita", 22500],
    ["Sharma ji ko do packet biscuit 40 rupe udhaar", "Sharma ji", 4000],
    ["Ramesh ko paanch kilo atta 210 rupaye udhaar", "Ramesh", 21000],
  ];

  it.each(creditSalePhrases.map((p, i) => [i + 1, ...p] as const))(
    "#%i credit sale: %s",
    (_idx, phrase, _cust, expectedPaise) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("sale");
      if (cmd.intent === "sale") {
        expect(cmd.credit).toBe(true);
        if (expectedPaise !== null) {
          expect(cmd.amountPaise).toBe(expectedPaise);
        }
      }
      // Also verify the engine reaches a confirmation/resolution step without falling into unknown.
      const res = handle(seededSession(), phrase, mkCtx());
      expect(res.outcome).not.toBe("unknown");
    },
  );

  // 26–40: Cash sales (cash / nakad / nagad / walk-in)
  const cashSalePhrases: [string, number][] = [
    ["2 kg atta 84 rupaye cash", 8400],
    ["1 kg cheeni 45 rupaye nakad", 4500],
    ["Priya ko 1 kg chawal 60 rupaye cash", 6000],
    ["Sharma ji ko 2 packet namak 50 rupaye nagad", 5000],
    ["1 litre doodh 64 rupaye cash", 6400],
    ["aadha kilo daal 65 rupaye nakad", 6500],
    ["3 biscuit 60 rs cash", 6000],
    ["Ramesh ko 1 litre tel 150 rupees cash", 15000],
    ["2 sabun 70 rupaye cash", 7000],
    ["1 packet chai 110 rupaye nakad", 11000],
    ["दो किलो आटा 84 रुपये नकद", 8400],
    ["एक किलो चीनी 45 रुपये कैश", 4500],
    ["Verma ji ko 2 kg atta 84 rupe cash", 8400],
    ["500 gram chawal 30 rupaye cash", 3000],
    ["1.5 kg atta 63 rupaye cash", 6300],
  ];

  it.each(cashSalePhrases.map((p, i) => [i + 26, ...p] as const))(
    "#%i cash sale: %s",
    (_idx, phrase, expectedPaise) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("sale");
      if (cmd.intent === "sale") {
        expect(cmd.credit).toBe(false);
        expect(cmd.amountPaise).toBe(expectedPaise);
      }
      const res = handle(seededSession(), phrase, mkCtx());
      expect(res.outcome).not.toBe("unknown");
    },
  );

  // 41–55: Payments received (diye / diya / paid / jama / wapas / mile)
  const paymentPhrases: [string, number][] = [
    ["Sharma ji ne 50 rupaye diye", 5000],
    ["Sharma ji ne sau rupaye diya", 10000],
    ["Ramesh paid 200 rupees", 20000],
    ["Priya ne 150 rs payment kiya", 15000],
    ["Verma ji ne 300 rupaye wapas diye", 30000],
    ["Sunita se 120 rupaye mile", 12000],
    ["Sharma ji ne 75 rupe diye", 7500],
    ["Ramesh ne 500 rupaye jama kiye", 50000],
    ["Priya ne 250 rupaye bhej diye", 25000],
    ["Verma ji ne do sau rupaye jama kara diye", 20000],
    ["शर्मा जी ने 100 रुपये दिए", 10000],
    ["रमेश ने 250 रुपये वापस किए", 25000],
    ["प्रिया ने 80 रुपये भुगतान किया", 8000],
    ["Sharma ji ne 1000 rupaye paid", 100000],
    ["Sunita ne 45.50 rupaye diye", 4550],
  ];

  it.each(paymentPhrases.map((p, i) => [i + 41, ...p] as const))(
    "#%i payment: %s",
    (_idx, phrase, expectedPaise) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("payment");
      if (cmd.intent === "payment") {
        expect(cmd.amountPaise).toBe(expectedPaise);
      }
      const res = handle(seededSession(), phrase, mkCtx());
      expect(res.outcome).not.toBe("unknown");
    },
  );

  // 56–67: Customer balance & khata queries
  const balancePhrases: string[] = [
    "Sharma ji ka balance batao",
    "Sharma ji ka kitna baaki hai",
    "Ramesh ka udhaar kitna hai",
    "Priya ka bakaya batao",
    "Verma ji ka hisaab kitna hai",
    "Sunita ka khata batao",
    "Sharma ji ka kitna baki hai",
    "Ramesh balance",
    "शर्मा जी का कितना बाकी है",
    "रमेश का बकाया बताओ",
    "Priya ka udhar batao",
    "Sharma ji ka kitna udhaar baaki hai",
  ];

  it.each(balancePhrases.map((p, i) => [i + 56, p] as const))(
    "#%i balance query: %s",
    (_idx, phrase) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("query_balance");
      const res = handle(seededSession(), phrase, mkCtx());
      expect(res.outcome).toBe("info");
    },
  );

  // 68–77: Owed list & daily totals
  const owedPhrases: string[] = [
    "kiska kitna baaki hai",
    "sabka udhaar dikhao",
    "sabhi ka bakaya list",
    "kis kis ka udhaar baaki hai",
    "किसका कितना बाकी है",
  ];
  const dailyTotalPhrases: string[] = [
    "aaj ka total batao",
    "aaj ka hisaab",
    "aaj kitna bika",
    "aaj ki bikri batao",
    "आज का हिसाब बताओ",
  ];

  it.each(owedPhrases.map((p, i) => [i + 68, p] as const))(
    "#%i owed list: %s",
    (_idx, phrase) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("query_owed_list");
      const res = handle(seededSession(), phrase, mkCtx());
      expect(res.outcome).toBe("info");
    },
  );

  it.each(dailyTotalPhrases.map((p, i) => [i + 73, p] as const))(
    "#%i daily total: %s",
    (_idx, phrase) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("query_daily_total");
      const res = handle(seededSession(), phrase, mkCtx());
      expect(res.outcome).toBe("info");
    },
  );

  // 78–85: Undo, cancel & amount corrections
  const undoPhrases: string[] = [
    "undo",
    "pichli entry hatao",
    "last entry cancel karo",
    "hatao",
    "ग़लती से हो गया, पिछली एंट्री हटाओ",
  ];
  const correctionPhrases: [string, number][] = [
    ["nahi 110 rupaye", 11000],
    ["galat 95 rs", 9500],
    ["नहीं 120 रुपये", 12000],
  ];

  it.each(undoPhrases.map((p, i) => [i + 78, p] as const))(
    "#%i undo: %s",
    (_idx, phrase) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("undo");
      const res = handle(seededSession(), phrase, mkCtx());
      expect(res.outcome).toBe("readback");
    },
  );

  it.each(correctionPhrases.map((p, i) => [i + 83, ...p] as const))(
    "#%i correction: %s",
    (_idx, phrase, expectedPaise) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("correction");
      if (cmd.intent === "correction") {
        expect(cmd.amountPaise).toBe(expectedPaise);
      }
    },
  );

  // 86–95: Voice-only navigation & app controls
  const navPhrases: [string, string][] = [
    ["khata kholo", "navigate"],
    ["bills dikhao", "navigate"],
    ["aaj ka hisaab kholo", "navigate"],
    ["home jao", "navigate"],
    ["setup kholo", "navigate"],
    ["demo kholo", "load_demo"],
    ["dark mode on karo", "set_theme"],
    ["light mode karo", "set_theme"],
    ["hindi mein bolo", "set_lang"],
    ["english mein karo", "set_lang"],
  ];

  it.each(navPhrases.map((p, i) => [i + 86, ...p] as const))(
    "#%i voice nav: %s",
    (_idx, phrase, expectedType) => {
      const action = parseVoiceControl(phrase, CUSTOMERS);
      expect(action?.type, `action: ${JSON.stringify(action)}`).toBe(expectedType);
    },
  );

  // 96–100: Confirmations & greetings
  const shortPhrases: [string, string][] = [
    ["haan", "yes"],
    ["theek hai", "yes"],
    ["nahi", "no"],
    ["namaste", "greeting"],
    ["नमस्ते", "greeting"],
  ];

  it.each(shortPhrases.map((p, i) => [i + 96, ...p] as const))(
    "#%i short/greeting: %s",
    (_idx, phrase, expectedIntent) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe(expectedIntent);
    },
  );
});
