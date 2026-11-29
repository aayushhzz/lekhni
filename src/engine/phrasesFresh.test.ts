// Fresh unseen batch (30 phrases + full multi-turn khata lifecycle) to verify zero-failure first-pass generalization.
import { describe, expect, it } from "vitest";
import { parseVoiceControl } from "../ai/voiceNav";
import { balance } from "../ledger/ledger";
import { parse } from "../parser/parse";
import { handle, newSession } from "./engine";
import type { Ctx, Customer, Item, Session, Shop } from "./types";

const SHOP: Shop = { id: "shop-1", prefix: "MK", taxStatus: "unregistered" };
const CUSTOMERS: Customer[] = [
  { id: "c-anita", name: "Anita ji", phoneLast4: "5512", lastVisit: "2026-11-28" },
  { id: "c-mohan", name: "Mohan Lal", phoneLast4: "7721", lastVisit: "2026-11-27" },
  { id: "c-kiran", name: "Kiran", phoneLast4: "6634", lastVisit: "2026-11-26" },
  { id: "c-deepak", name: "Deepak", phoneLast4: "1190", lastVisit: "2026-11-25" },
];
const ITEMS: Item[] = [
  { name: "besan", aliases: ["बेसन"], unit: "kg", taxRatePercent: null, defaultPaise: 9000 },
  { name: "poha", aliases: ["पोहा"], unit: "kg", taxRatePercent: null, defaultPaise: 5500 },
  { name: "ghee", aliases: ["घी"], unit: "l", taxRatePercent: null, defaultPaise: 60000 },
  { name: "sooji", aliases: ["suji", "सूजी"], unit: "kg", taxRatePercent: null, defaultPaise: 4800 },
  { name: "surf", aliases: ["detergent", "सर्फ"], unit: "pkt", taxRatePercent: null, defaultPaise: 12000 },
  { name: "parle", aliases: ["parle-g", "बिस्किट"], unit: "pkt", taxRatePercent: null, defaultPaise: 1000 },
  { name: "colgate", aliases: ["toothpaste", "पेस्ट"], unit: "pcs", taxRatePercent: null, defaultPaise: 6500 },
];

function mkCtx(): Ctx {
  let n = 0;
  return {
    now: "2026-11-29T14:00:00+05:30",
    nowMs: Date.UTC(2026, 10, 29, 8, 30),
    newId: () => `id-${++n}`,
  };
}

function seeded(): Session {
  const ctx = mkCtx();
  let s = newSession(SHOP, CUSTOMERS, ITEMS, "hinglish");
  s = handle(s, "Anita ji ko 1 kg besan 90 rupaye udhaar", ctx).session;
  s = handle(s, "haan", ctx).session;
  return s;
}

describe("30 fresh unseen khata, udhaar & end-to-end flow phrases", () => {
  // 1–8: Credit sales (fresh items, customers, Devanagari, Whisper variants, aux 'do')
  const freshCredit: [string, number][] = [
    ["Anita ji ko 2 kg besan 180 rupaye udhaar likh do", 18000],
    ["Mohan ko aadha kilo poha 28 rupe udaahar", 2800],
    ["Kiran ko 3 colgate 195 rs udhaar chada do", 19500],
    ["Deepak ko 500 gram sooji 24 rupay baki", 2400],
    ["अनीता जी को एक लीटर घी 600 रुपये उधार", 60000],
    ["मोहन को दो पैकेट सर्फ 240 रुपये बाकी", 24000],
    ["Kiran ko 4 parle 40 rupaye udhari daal do", 4000],
    ["Deepak ko 1.5 kg poha 82.50 rupaye udhaar", 8250],
  ];

  it.each(freshCredit.map((c, i) => [i + 1, ...c] as const))(
    "#%i fresh credit: %s",
    (_i, phrase, expectedPaise) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("sale");
      if (cmd.intent === "sale") {
        expect(cmd.credit).toBe(true);
        expect(cmd.amountPaise).toBe(expectedPaise);
      }
    },
  );

  // 9–13: Cash sales
  const freshCash: [string, number][] = [
    ["2 colgate 130 rs cash", 13000],
    ["1 kg besan 90 rupaye nakad", 9000],
    ["Deepak ko 3 parle 30 rupe cash de do", 3000],
    ["आधा किलो पोहा 28 रुपये नकद", 2800],
    ["1 packet surf 120 rupees nagad", 12000],
  ];

  it.each(freshCash.map((c, i) => [i + 9, ...c] as const))(
    "#%i fresh cash: %s",
    (_i, phrase, expectedPaise) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("sale");
      if (cmd.intent === "sale") {
        expect(cmd.credit).toBe(false);
        expect(cmd.amountPaise).toBe(expectedPaise);
      }
    },
  );

  // 14–19: Payments
  const freshPayments: [string, number][] = [
    ["Anita ji paid 150 rs", 15000],
    ["Mohan se 200 rupaye mile", 20000],
    ["Kiran ne 100 rupe jama kar diye", 10000],
    ["Deepak ne 75 rupaye bheje", 7500],
    ["अनीता जी ने 90 रुपये जमा किए", 9000],
    ["किरण से 50 रुपये मिले", 5000],
  ];

  it.each(freshPayments.map((c, i) => [i + 14, ...c] as const))(
    "#%i fresh payment: %s",
    (_i, phrase, expectedPaise) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe("payment");
      if (cmd.intent === "payment") {
        expect(cmd.amountPaise).toBe(expectedPaise);
      }
    },
  );

  // 20–24: Balances, owed list & daily totals
  const freshQueries: [string, string][] = [
    ["Anita ji ka hisab bata do", "query_balance"],
    ["मोहन का खाता बताओ", "query_balance"],
    ["किस किस का बाकी है", "query_owed_list"],
    ["aaj ka hisab bata do", "query_daily_total"],
    ["आज का कुल हिसाब बताओ", "query_daily_total"],
  ];

  it.each(freshQueries.map((c, i) => [i + 20, ...c] as const))(
    "#%i fresh query: %s",
    (_i, phrase, expectedIntent) => {
      const cmd = parse(phrase);
      expect(cmd.intent, `parsed: ${JSON.stringify(cmd)}`).toBe(expectedIntent);
      expect(handle(seeded(), phrase, mkCtx()).outcome).toBe("info");
    },
  );

  // 25–29: Undo, correction & voice nav
  it("#25 fresh undo: पिछली एंट्री हटा दो", () => {
    const cmd = parse("पिछली एंट्री हटा दो");
    expect(cmd.intent).toBe("undo");
    expect(handle(seeded(), "पिछली एंट्री हटा दो", mkCtx()).outcome).toBe("readback");
  });

  it("#26 fresh correction: nahi 175 rupe", () => {
    const cmd = parse("nahi 175 rupe");
    expect(cmd.intent).toBe("correction");
    if (cmd.intent === "correction") expect(cmd.amountPaise).toBe(17500);
  });

  it("#27 fresh voice nav: bills kholo", () => {
    expect(parseVoiceControl("bills kholo", CUSTOMERS)).toEqual({ type: "navigate", view: "bills" });
  });

  it("#28 fresh voice nav: khata dikhao", () => {
    expect(parseVoiceControl("khata dikhao", CUSTOMERS)).toEqual({ type: "navigate", view: "khata" });
  });

  it("#29 fresh voice nav: Anita ji ka khata kholo", () => {
    expect(parseVoiceControl("Anita ji ka khata kholo", CUSTOMERS)).toEqual({
      type: "open_customer",
      customerId: "c-anita",
      customerName: "Anita ji",
    });
  });

  // 30: Full multi-turn khata lifecycle (sale -> confirm -> payment -> confirm -> balance -> undo -> confirm)
  it("#30 end-to-end multi-turn khata lifecycle", () => {
    const ctx = mkCtx();
    let s = newSession(SHOP, CUSTOMERS, ITEMS, "hinglish");
    // 1. Credit sale ₹180 to Anita ji
    let t = handle(s, "Anita ji ko 2 kg besan 180 rupaye udhaar likh do", ctx);
    expect(t.outcome).toBe("readback");
    t = handle(t.session, "haan", ctx);
    expect(t.outcome).toBe("saved");
    expect(balance(t.session.ledger, "c-anita")).toBe(18000);
    // 2. Partial payment ₹50 from Anita ji
    t = handle(t.session, "Anita ji se 50 rupe mile", ctx);
    expect(t.outcome).toBe("readback");
    t = handle(t.session, "theek hai", ctx);
    expect(t.outcome).toBe("saved");
    expect(balance(t.session.ledger, "c-anita")).toBe(13000);
    // 3. Balance query
    t = handle(t.session, "Anita ji ka hisab bata do", ctx);
    expect(t.outcome).toBe("info");
    expect(t.reply).toContain("130");
    // 4. Undo last entry (reverses ₹50 payment -> back to ₹180)
    t = handle(t.session, "pichli entry hatao", ctx);
    expect(t.outcome).toBe("readback");
    t = handle(t.session, "haan", ctx);
    expect(t.outcome).toBe("saved");
    expect(balance(t.session.ledger, "c-anita")).toBe(18000);
  });

  it("#31 non-divisible decimal weight and total (1.5 kg for ₹92.50) saves exact integer paise", () => {
    const ctx = mkCtx();
    const s = newSession(SHOP, CUSTOMERS, ITEMS, "hinglish");
    let t = handle(s, "Mohan ko 1.5 kg poha 92.50 rupaye udhaar", ctx);
    expect(t.outcome).toBe("readback");
    expect(t.readbackTotalPaise).toBe(9250);
    t = handle(t.session, "haan", ctx);
    expect(t.outcome).toBe("saved");
    expect(balance(t.session.ledger, "c-mohan")).toBe(9250);
  });
});
