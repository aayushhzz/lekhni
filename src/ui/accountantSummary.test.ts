import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { computeLine } from "../domain/tax";
import { newSession } from "../engine/engine";
import type { Customer, Item, Lang, Session, Shop } from "../engine/types";
import { appendEntry, cancelBill, emptyLedger, financialYearOf, issueBill } from "../ledger/ledger";
import type { BillLine, LedgerState } from "../ledger/types";
import { accountantSummaryForScreen, detectScreenQuestionTarget, type ScreenView } from "./accountantSummary";
import type { Profile } from "./state";

const BANNED_WORDS = /\b(submitted|filed|approved|guaranteed)\b/i;

const NOW_ISO = "2026-12-13T11:30:00+05:30";
const DAY_KEY = "2026-12-13";
const YESTERDAY_ISO = "2026-12-12T15:00:00+05:30";
const OLD_PAYMENT_ISO = "2026-11-20T10:00:00+05:30"; // 23 days before 2026-12-13
const RECENT_PAYMENT_ISO = "2026-12-10T10:00:00+05:30"; // 3 days before 2026-12-13

const BASE_PROFILE: Profile = {
  name: "Gupta Kirana Store",
  address: "Main Market, Jaipur",
  phone: "9876543210",
  gstin: "08ABCDE1234F1Z5",
  stateCode: "08",
  upiId: "guptakirana@upi",
};

const CUSTOMERS: Customer[] = [
  { id: "c1", name: "Ramesh Sharma", phoneLast4: "1111", lastVisit: "2026-12-13" },
  { id: "c2", name: "Suresh Verma", phoneLast4: "2222", lastVisit: "2026-12-12" },
  { id: "c3", name: "Meena Devi", phoneLast4: "3333", lastVisit: "2026-12-10" },
  { id: "c4", name: "Anita Patel", phoneLast4: "4444", lastVisit: "2026-12-01" },
];

const ITEMS_MIXED: Item[] = [
  { name: "atta", aliases: [], unit: "kg", taxRatePercent: 5, defaultPaise: 4500, hsn: "1101" },
  { name: "tel", aliases: [], unit: "l", taxRatePercent: null, defaultPaise: 14000, hsn: null },
  { name: "cheeni", aliases: [], unit: "kg", taxRatePercent: 5, defaultPaise: null, hsn: "" },
];

const ITEMS_COMPLETE: Item[] = [
  { name: "atta", aliases: [], unit: "kg", taxRatePercent: 5, defaultPaise: 4500, hsn: "1101" },
  { name: "dal", aliases: [], unit: "kg", taxRatePercent: 0, defaultPaise: 13000, hsn: "0713" },
];

function makeLine(itemName: string, unitPricePaise: number, taxRatePercent: number | null): BillLine {
  const tax = computeLine({
    qtyBase: 1000,
    perUnitBase: 1000,
    unitPricePaise,
    taxRatePercent,
    intraState: true,
    priceIncludesTax: true,
  });
  return {
    itemName,
    qty: 1,
    unit: "kg",
    qtyBase: 1000,
    perUnitBase: 1000,
    unitPricePaise,
    taxRatePercent,
    taxablePaise: tax.taxablePaise,
    taxPaise: tax.taxPaise,
    linePaise: tax.linePaise,
    priceIncludesTax: true,
  };
}

function addBill(
  ledger: LedgerState,
  opts: {
    id: string;
    kind: "cash" | "credit";
    customerId: string | null;
    itemName: string;
    amountPaise: number;
    taxRatePercent: number | null;
    createdAt: string;
  },
): LedgerState {
  const line = makeLine(opts.itemName, opts.amountPaise, opts.taxRatePercent);
  return issueBill(ledger, {
    shopId: "shop-1",
    billId: opts.id,
    entryId: `e-${opts.id}`,
    prefix: "INV",
    fy: financialYearOf(opts.createdAt),
    kind: opts.kind,
    customerId: opts.customerId,
    lines: [line],
    totalPaise: line.linePaise,
    createdAt: opts.createdAt,
    confirmedByUser: true,
  });
}

function buildRichSession(lang: Lang = "en", taxStatus: Shop["taxStatus"] = "regular"): Session {
  const shop: Shop = { id: "shop-1", prefix: "INV", taxStatus };
  let ledger = emptyLedger();

  // Yesterday: 1 cash bill (₹400) + 1 credit bill for Ramesh (₹600, tax not set)
  ledger = addBill(ledger, {
    id: "b1", kind: "cash", customerId: null, itemName: "atta", amountPaise: 40000, taxRatePercent: 5, createdAt: YESTERDAY_ISO,
  });
  ledger = addBill(ledger, {
    id: "b2", kind: "credit", customerId: "c1", itemName: "tel", amountPaise: 60000, taxRatePercent: null, createdAt: YESTERDAY_ISO,
  });

  // Older credit + old payment for Suresh (₹2,000 credit, ₹500 paid 23 days ago -> ₹1,500 due)
  ledger = addBill(ledger, {
    id: "b3", kind: "credit", customerId: "c2", itemName: "atta", amountPaise: 200000, taxRatePercent: 5, createdAt: OLD_PAYMENT_ISO,
  });
  ledger = appendEntry(ledger, {
    id: "p1", shopId: "shop-1", customerId: "c2", kind: "payment", amountPaise: -50000,
    reversesEntryId: null, confirmedByUser: true, billId: null, createdAt: OLD_PAYMENT_ISO, source: "text", note: null,
  });

  // Ramesh gets ₹3,400 more credit today -> Ramesh total ₹4,000 due, recent payment 3 days ago (₹1,000 paid after ₹1,000 older credit)
  ledger = addBill(ledger, {
    id: "b4", kind: "credit", customerId: "c1", itemName: "atta", amountPaise: 100000, taxRatePercent: 5, createdAt: RECENT_PAYMENT_ISO,
  });
  ledger = appendEntry(ledger, {
    id: "p2", shopId: "shop-1", customerId: "c1", kind: "payment", amountPaise: -100000,
    reversesEntryId: null, confirmedByUser: true, billId: null, createdAt: RECENT_PAYMENT_ISO, source: "text", note: null,
  });
  ledger = addBill(ledger, {
    id: "b5", kind: "credit", customerId: "c1", itemName: "atta", amountPaise: 340000, taxRatePercent: 5, createdAt: NOW_ISO,
  });

  // Meena holds an advance of ₹500
  ledger = appendEntry(ledger, {
    id: "p3", shopId: "shop-1", customerId: "c3", kind: "payment", amountPaise: -50000,
    reversesEntryId: null, confirmedByUser: true, billId: null, createdAt: NOW_ISO, source: "text", note: null,
  });

  // Today cash bill (₹1,600) and a cancelled bill (₹200)
  ledger = addBill(ledger, {
    id: "b6", kind: "cash", customerId: null, itemName: "atta", amountPaise: 160000, taxRatePercent: 5, createdAt: NOW_ISO,
  });
  ledger = addBill(ledger, {
    id: "b7", kind: "cash", customerId: null, itemName: "atta", amountPaise: 20000, taxRatePercent: 5, createdAt: NOW_ISO,
  });
  ledger = cancelBill(ledger, {
    billId: "b7", reversalId: "rev-b7", reason: "wrong entry", createdAt: NOW_ISO, confirmedByUser: true,
  });

  return {
    ...newSession(shop, CUSTOMERS, ITEMS_MIXED, lang),
    ledger,
  };
}

describe("accountantSummaryForScreen", () => {
  it("khata: reports total receivables, due count, >40% concentration priority, longest-overdue days, and action", () => {
    const session = buildRichSession("en");
    const out = accountantSummaryForScreen({
      session,
      profile: BASE_PROFILE,
      view: { name: "khata" },
      nowIso: NOW_ISO,
      dayKey: DAY_KEY,
    });

    // Ramesh owes ₹4,000, Suresh owes ₹1,500 -> total ₹5,500 across 2 customers; Ramesh is 73% (>40%)
    expect(out).toContain("₹5,500");
    expect(out).toContain("2 customers");
    expect(out).toContain("Ramesh Sharma");
    expect(out).toContain("73%");
    expect(out.toLowerCase()).toContain("priority");
    expect(out).toContain("Suresh Verma");
    expect(out).toContain("23 days");
    expect(out.toLowerCase()).toMatch(/reminder|payment/);
  });

  it("khata: handles settled accounts with zero due and notes advances", () => {
    const shop: Shop = { id: "shop-1", prefix: "INV", taxStatus: "unregistered" };
    let ledger = emptyLedger();
    ledger = appendEntry(ledger, {
      id: "adv-1", shopId: "shop-1", customerId: "c3", kind: "payment", amountPaise: -30000,
      reversesEntryId: null, confirmedByUser: true, billId: null, createdAt: NOW_ISO, source: "text", note: null,
    });
    const session = { ...newSession(shop, CUSTOMERS, ITEMS_COMPLETE, "hinglish"), ledger };
    const out = accountantSummaryForScreen({
      session, profile: BASE_PROFILE, view: { name: "khata" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
    });
    expect(out).toContain("koi udhaar baaki nahi");
    expect(out).toContain("1 ka advance");
  });

  it("khata: handles due customers with no payment recorded yet", () => {
    const shop: Shop = { id: "shop-1", prefix: "INV", taxStatus: "unregistered" };
    let ledger = emptyLedger();
    ledger = addBill(ledger, {
      id: "b1", kind: "credit", customerId: "c1", itemName: "atta", amountPaise: 50000, taxRatePercent: null, createdAt: YESTERDAY_ISO,
    });
    ledger = addBill(ledger, {
      id: "b2", kind: "credit", customerId: "c2", itemName: "atta", amountPaise: 50000, taxRatePercent: null, createdAt: YESTERDAY_ISO,
    });
    const session = { ...newSession(shop, CUSTOMERS, ITEMS_COMPLETE, "en"), ledger };
    const out = accountantSummaryForScreen({
      session, profile: BASE_PROFILE, view: { name: "khata" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
    });
    expect(out).toContain("₹1,000");
    expect(out).toContain("50%");
    expect(out).toContain("No payment has been recorded yet");
  });

  it("customer: handles udhaar overdue, recent udhaar, advance, settled, and missing customer", () => {
    const session = buildRichSession("en");

    // Overdue customer (Suresh: ₹1,500 due, 23 days since payment, 2 entries)
    const suresh = accountantSummaryForScreen({
      session, profile: BASE_PROFILE, view: { name: "customer", id: "c2" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
    });
    expect(suresh).toContain("Suresh Verma");
    expect(suresh).toContain("₹1,500");
    expect(suresh).toContain("2 entries");
    expect(suresh).toContain("23 days");
    expect(suresh.toLowerCase()).toContain("reminder");

    // Advance customer (Meena: ₹500 advance, paid today)
    const meena = accountantSummaryForScreen({
      session, profile: BASE_PROFILE, view: { name: "customer", id: "c3" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
    });
    expect(meena).toContain("Meena Devi");
    expect(meena).toContain("advance");
    expect(meena).toContain("₹500");
    expect(meena).toContain("today");
    expect(meena.toLowerCase()).toContain("new bill");

    // Settled customer (Anita: ₹0, 0 entries, no payment yet)
    const anita = accountantSummaryForScreen({
      session, profile: BASE_PROFILE, view: { name: "customer", id: "c4" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
    });
    expect(anita).toContain("Anita Patel");
    expect(anita).toContain("settled");
    expect(anita).toContain("No payment has been recorded yet");

    // Missing customer
    const missing = accountantSummaryForScreen({
      session, profile: BASE_PROFILE, view: { name: "customer", id: "unknown" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
    });
    expect(missing).toContain("not found");
  });

  it("bills: reports count, issued value, tax-not-set count, cancelled count, and latest bill + customer", () => {
    const session = buildRichSession("en", "regular");
    const out = accountantSummaryForScreen({
      session, profile: BASE_PROFILE, view: { name: "bills" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
    });
    // 7 bills total (b1..b7), b7 cancelled -> 6 issued: 400 + 600 + 2000 + 1000 + 3400 + 1600 = ₹9,000
    expect(out).toContain("7 bills");
    expect(out).toContain("₹9,000");
    expect(out).toContain("1 issued bill has tax not set");
    expect(out).toContain("1 bill is cancelled");
    expect(out).toContain("INV/2026-27/0007");
    expect(out).toContain("Cash");
  });

  it("bill: summarizes issued regular with tax-not-set, issued GST-ready with UPI, and cancelled bill", () => {
    const session = buildRichSession("en", "regular");

    // b2: Ramesh Sharma, ₹600, tax not set, UPI ready
    const b2 = accountantSummaryForScreen({
      session, profile: BASE_PROFILE, view: { name: "bill", id: "b2" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
    });
    expect(b2).toContain("INV/2026-27/0002");
    expect(b2).toContain("Ramesh Sharma");
    expect(b2).toContain("₹600");
    expect(b2.toLowerCase()).toContain("tax rate is not set");
    expect(b2).toContain("guptakirana@upi");

    // b5: Ramesh Sharma, ₹3,400, GST set, no UPI
    const b5NoUpi = accountantSummaryForScreen({
      session, profile: { ...BASE_PROFILE, upiId: null }, view: { name: "bill", id: "b5" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
    });
    expect(b5NoUpi).toContain("INV/2026-27/0005");
    expect(b5NoUpi).toContain("GST tax rates are set");
    expect(b5NoUpi).toContain("UPI ID");

    // b7: Cancelled bill
    const b7 = accountantSummaryForScreen({
      session, profile: BASE_PROFILE, view: { name: "bill", id: "b7" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
    });
    expect(b7).toContain("INV/2026-27/0007");
    expect(b7).toContain("cancelled");
    expect(b7).toContain("wrong entry");
  });

  it("today: reports net sales, cash vs udhaar split %, payments vs credit insight, and yesterday highlight", () => {
    const session = buildRichSession("en");
    const out = accountantSummaryForScreen({
      session, profile: BASE_PROFILE, view: { name: "today" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
    });
    // Today: cash ₹1,600 (b6, since b7 reversed), credit ₹3,400 (b5) -> total ₹5,000 -> 32% cash, 68% udhaar
    // Payments today: ₹500 (Meena p3) vs ₹3,400 credit given -> gap ₹2,900, cash inflow ₹2,100
    // Yesterday: ₹1,000 (2 bills)
    expect(out).toContain("₹5,000");
    expect(out).toContain("32% cash");
    expect(out).toContain("68% udhaar");
    expect(out).toContain("₹500");
    expect(out).toContain("₹3,400");
    expect(out).toContain("₹2,900");
    expect(out).toContain("Yesterday's sales: ₹1,000 (2 bills).");
  });

  it("setup: reports shop name, GST regime, item count, missing MRP/GST/HSN, and UPI readiness", () => {
    const session = buildRichSession("en", "regular");
    const outIncomplete = accountantSummaryForScreen({
      session, profile: { ...BASE_PROFILE, upiId: null }, view: { name: "setup" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
    });
    expect(outIncomplete).toContain("Gupta Kirana Store");
    expect(outIncomplete).toContain("Regular GST");
    expect(outIncomplete).toContain("3 items");
    expect(outIncomplete).toContain("1 missing MRP");
    expect(outIncomplete).toContain("1 missing GST rate");
    expect(outIncomplete).toContain("2 missing HSN");
    expect(outIncomplete).toContain("UPI ID is not set yet");

    const completeSession = newSession({ id: "shop-1", prefix: "INV", taxStatus: "regular" }, CUSTOMERS, ITEMS_COMPLETE, "en");
    const outComplete = accountantSummaryForScreen({
      session: completeSession, profile: BASE_PROFILE, view: { name: "setup" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
    });
    expect(outComplete).toContain("2 items");
    expect(outComplete).toContain("All items have MRP, GST rates, and HSN codes configured");
    expect(outComplete).toContain("guptakirana@upi");
  });

  it("home / talk: returns lastReply when provided, otherwise returns accountant pulse", () => {
    const session = buildRichSession("en");
    const withReply = accountantSummaryForScreen({
      session, profile: BASE_PROFILE, view: { name: "talk" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
      lastReply: "Recorded: bill INV/2026-27/0006, ₹1,600 cash sale.",
    });
    expect(withReply).toBe("Recorded: bill INV/2026-27/0006, ₹1,600 cash sale.");

    const pulseHome = accountantSummaryForScreen({
      session, profile: BASE_PROFILE, view: { name: "home" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
    });
    expect(pulseHome).toContain("₹5,000");
    expect(pulseHome).toContain("₹5,500");
    expect(pulseHome).toContain("Ramesh Sharma");
    expect(pulseHome).toContain("₹4,000");
  });

  it("supports hi, hinglish, and en across all views and never emits banned words", () => {
    const views: ScreenView[] = [
      { name: "home" },
      { name: "talk" },
      { name: "khata" },
      { name: "customer", id: "c1" },
      { name: "bills" },
      { name: "bill", id: "b2" },
      { name: "today" },
      { name: "setup" },
    ];
    for (const lang of ["hi", "hinglish", "en"] as const) {
      const session = buildRichSession(lang, "regular");
      for (const view of views) {
        const text = accountantSummaryForScreen({
          session, profile: BASE_PROFILE, view, nowIso: NOW_ISO, dayKey: DAY_KEY,
        });
        expect(text.trim().length).toBeGreaterThan(20);
        expect(BANNED_WORDS.test(text)).toBe(false);
      }
      // Also check Hindi Devanagari script actually appears for lang === "hi"
      const hiKhata = accountantSummaryForScreen({
        session, profile: BASE_PROFILE, view: { name: "khata" }, nowIso: NOW_ISO, dayKey: DAY_KEY,
      });
      if (lang === "hi") {
        expect(/[\u0900-\u097F]/.test(hiKhata)).toBe(true);
      }
    }
  });

  it("stays pure: no Date.now(), fetch(, toFixed(, parseFloat(, or DOM globals in source", () => {
    const src = readFileSync(join(__dirname, "accountantSummary.ts"), "utf8");
    expect(src).not.toMatch(/\bDate\.now\b/);
    expect(src).not.toMatch(/\bfetch\s*\(/);
    expect(src).not.toMatch(/toFixed\(/);
    expect(src).not.toMatch(/parseFloat\(/);
    expect(src).not.toMatch(/\b(window|document)\b/);
  });
});

describe("detectScreenQuestionTarget", () => {
  it("detects open-ended screen summary questions in Hinglish, Hindi, and English", () => {
    expect(detectScreenQuestionTarget("khata kaisa chal raha hai")).toBe("khata");
    expect(detectScreenQuestionTarget("aaj ka hisaab batao")).toBe("today");
    expect(detectScreenQuestionTarget("bills ka kya haal hai")).toBe("bills");
    expect(detectScreenQuestionTarget("setup check karo")).toBe("setup");

    expect(detectScreenQuestionTarget("खाता कैसा चल रहा है")).toBe("khata");
    expect(detectScreenQuestionTarget("आज का हिसाब बताओ")).toBe("today");
    expect(detectScreenQuestionTarget("बिल्स का क्या हाल है")).toBe("bills");
    expect(detectScreenQuestionTarget("सेटअप जांचो")).toBe("setup");

    expect(detectScreenQuestionTarget("how is my khata doing?")).toBe("khata");
    expect(detectScreenQuestionTarget("summarize today's sales")).toBe("today");
    expect(detectScreenQuestionTarget("what is the status of my bills?")).toBe("bills");
    expect(detectScreenQuestionTarget("check my shop setup")).toBe("setup");
    expect(detectScreenQuestionTarget("gst bills ka status batao")).toBe("bills");
    expect(detectScreenQuestionTarget("upi status check karo")).toBe("setup");
  });

  it("returns null for pure navigation, transactions, specific balances, or ambiguous inputs", () => {
    expect(detectScreenQuestionTarget("khata kholo")).toBeNull();
    expect(detectScreenQuestionTarget("open bills")).toBeNull();
    expect(detectScreenQuestionTarget("setup dikhao")).toBeNull();
    expect(detectScreenQuestionTarget("Ramesh ko 500 udhaar likho")).toBeNull();
    expect(detectScreenQuestionTarget("2 kg atta 100 rupaye")).toBeNull();
    expect(detectScreenQuestionTarget("Ramesh ka bill banao")).toBeNull();
    expect(detectScreenQuestionTarget("bill cancel karo")).toBeNull();
    expect(detectScreenQuestionTarget("Ramesh ka baaki kitna hai")).toBeNull();
    expect(detectScreenQuestionTarget("kiska kitna udhaar hai")).toBeNull();
    expect(detectScreenQuestionTarget("khata aur bills dono batao")).toBeNull();
    expect(detectScreenQuestionTarget("namaste")).toBeNull();
    expect(detectScreenQuestionTarget("")).toBeNull();
  });
});
