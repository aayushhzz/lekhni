// K08. Pure app state helpers: storage, clock, today's summary, bill text. No DOM here, so they are testable.
import { dailyNet, newSession, handle } from "../engine/engine";
import type { Ctx, Customer, Item, Session, Shop, Turn, TaxStatus } from "../engine/types";
import type { BillDocument } from "../billing/bill";
import { buildBillDocument, renderBillText, type ShopProfile, type ShopRegime } from "../billing/bill";
import type { Bill, LedgerState } from "../ledger/types";
import { balance } from "../ledger/ledger";
import type { CustomerRecord } from "../shop/shop";
import type { CollectionsState } from "../collections/state";
import type { CommitmentState } from "../problems/commitments";
import type { CashOnHand } from "../problems/detect";
import type { AdvisorMemory } from "../advisor/memory";
import type { PurchaseBill } from "../purchases/purchases";
import type { CustomerCreditRule } from "../ledger/creditLimit";

export type BusinessType = "trader" | "service";

export const STORAGE_KEY = "lekhni.v1";

/** Shop details printed on bills (K08 §2.6). Session holds the engine's view; this holds the printed view. */
export interface Profile {
  name: string;
  address: string;
  phone: string;
  gstin: string | null;
  stateCode: string | null;
  upiId: string | null;
}

export interface Saved {
  session: Session | null;
  profile: Profile | null;
  /** K16 customer records: the single store for phone, consent and aliases (K17 §2.1, §2.3). On this phone only; never logged. */
  customerRecords?: CustomerRecord[];
  businessType?: BusinessType;
  commitments?: CommitmentState;
  cashOnHand?: CashOnHand | null;
  reminders?: CollectionsState;
  dismissedAlertIds?: string[];
  advisorMemory?: AdvisorMemory;
  purchases?: PurchaseBill[];
  creditRules?: Record<string, CustomerCreditRule>;
  reconciledUtrs?: string[];
}

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

type LegacyPhones = Record<string, { phone: string; consent: { at: string; recordedBy: string } }>;

/** Early K17 builds kept phones in a separate `phones` map; fold them into K16 records once, on load. */
function fromLegacyPhones(v: Saved & { phones?: LegacyPhones }): CustomerRecord[] {
  const shopId = v.session?.shop.id ?? "";
  return (v.session?.customers ?? []).map((c) => {
    const p = v.phones?.[c.id];
    return {
      id: c.id, shopId, name: c.name, phone: p?.phone ?? null, consent: p?.consent ?? null, deletedAt: null,
      source: "typed" as const, aliases: c.aliases ?? [], contactRef: null, whatsappOptIn: null,
    };
  });
}

/** Reads the saved state. Any failure (no storage, bad JSON) gives a fresh start, never a crash. */
export function loadSaved(store: KeyValueStore | null): Saved {
  try {
    const raw = store?.getItem(STORAGE_KEY);
    if (!raw) return { session: null, profile: null };
    const v = JSON.parse(raw) as Saved;
    return {
      session: v.session ?? null,
      profile: v.profile ?? null,
      customerRecords: v.customerRecords ?? fromLegacyPhones(v),
      businessType: v.businessType ?? "trader",
      commitments: v.commitments ?? { events: [] },
      cashOnHand: v.cashOnHand ?? null,
      reminders: v.reminders ?? { events: [] },
      dismissedAlertIds: v.dismissedAlertIds ?? [],
      advisorMemory: v.advisorMemory ?? { byType: {}, bySubject: {}, dismissed: {} },
      purchases: v.purchases ?? [],
      creditRules: v.creditRules ?? {},
      reconciledUtrs: v.reconciledUtrs ?? [],
    };
  } catch {
    return { session: null, profile: null };
  }
}

/** Writes the saved state. Returns false when storage is unavailable; the app keeps working in memory. */
export function saveState(store: KeyValueStore | null, saved: Saved): boolean {
  try {
    store?.setItem(STORAGE_KEY, JSON.stringify(saved));
    return true;
  } catch {
    return false;
  }
}

/** Clock for the engine. India Standard Time (+05:30) is fixed, so no timezone library is needed. */
export function ctxAt(ms: number, newId: () => string): Ctx {
  const ist = new Date(ms + 330 * 60 * 1000).toISOString().slice(0, 19);
  return { now: `${ist}+05:30`, nowMs: ms, newId };
}

export function dayKeyOf(ctx: Ctx): string {
  return ctx.now.slice(0, 10);
}

export function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === "function") return c.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Runs one typed or spoken utterance through the engine (K05). Nothing is saved without a yes. */
export function runTurn(s: Session, text: string, ctx: Ctx): Turn {
  return handle(s, text, ctx);
}

export function startSession(shop: Shop, items: Item[], lang: Session["lang"]): Session {
  return newSession(shop, [], items, lang);
}

export interface DaySummary {
  net: number;          // sales less reversals of sales made today (engine's rule)
  cashSalesPaise: number;
  creditSalesPaise: number;
  paymentsPaise: number;
  billCount: number;
}

/** Today's figures. Payments are shown as received; their reversals are netted out. */
export function daySummary(l: LedgerState, day: string): DaySummary {
  const byId = new Map(l.entries.map((e) => [e.id, e]));
  let cash = 0;
  let credit = 0;
  let payments = 0;
  for (const e of l.entries) {
    if (e.kind === "cash_sale" && e.createdAt.slice(0, 10) === day) cash += e.amountPaise;
    else if (e.kind === "credit_sale" && e.createdAt.slice(0, 10) === day) credit += e.amountPaise;
    else if (e.kind === "payment" && e.createdAt.slice(0, 10) === day) payments += -e.amountPaise;
    else if (e.kind === "reversal" && e.reversesEntryId) {
      const o = byId.get(e.reversesEntryId);
      if (!o || o.createdAt.slice(0, 10) !== day) continue;
      if (o.kind === "cash_sale") cash += e.amountPaise;
      else if (o.kind === "credit_sale") credit += e.amountPaise;
      else if (o.kind === "payment") payments -= e.amountPaise;
    }
  }
  return {
    net: dailyNet(l, day),
    cashSalesPaise: cash,
    creditSalesPaise: credit,
    paymentsPaise: payments,
    billCount: l.bills.filter((b) => b.createdAt.slice(0, 10) === day && b.status === "issued").length,
  };
}

/** Customers with a positive balance, biggest first (the "who owes" list). */
export function owedRows(s: Session, limit: number | null): { customer: Customer; balance: number }[] {
  const rows = s.customers
    .map((c) => ({ customer: c, balance: balance(s.ledger, c.id) }))
    .filter((r) => r.balance > 0)
    .sort((a, b) => b.balance - a.balance);
  return limit === null ? rows : rows.slice(0, limit);
}

export function regimeOf(status: TaxStatus | undefined): ShopRegime {
  return status === "regular" || status === "composition" ? status : "unregistered";
}

export function shopProfileFor(shop: Shop, profile: Profile): ShopProfile {
  return {
    name: profile.name,
    address: profile.address,
    phone: profile.phone,
    gstin: profile.gstin,
    stateCode: profile.stateCode,
    regime: regimeOf(shop.taxStatus),
    upiId: profile.upiId,
  };
}

/** Bill document for one saved bill, from the ledger's stored lines and the shop's item table (L5). */
export function billDocumentFor(s: Session, profile: Profile, bill: Bill): BillDocument {
  const customer = s.customers.find((c) => c.id === bill.customerId);
  const hsnByItem: Record<string, string | null> = {};
  for (const it of s.items) hsnByItem[it.name] = it.hsn ?? null;
  return buildBillDocument({
    shop: shopProfileFor(s.shop, profile),
    bill,
    customer: { name: customer?.name ?? null, phone: null, phoneConsent: false, stateCode: null },
    hsnByItem,
  });
}

export function billText(s: Session, profile: Profile, bill: Bill): string {
  return renderBillText(billDocumentFor(s, profile, bill));
}

/** True when a bill line has no tax rate, so the bill must say "tax not set" (L5). */
export function hasTaxNotSet(bill: Bill, regime: ShopRegime): boolean {
  return regime === "regular" && bill.lines.some((l) => l.taxRatePercent === null);
}

/** "12.5" or "100" rupees to integer paise, with no float maths. Null when not a plain amount (L1). */
export function parseRupeesToPaise(text: string): number | null {
  const m = /^\s*(\d{1,9})(?:\.(\d{1,2}))?\s*$/.exec(text);
  if (!m) return null;
  return Number(m[1]) * 100 + Number(((m[2] ?? "") + "00").slice(0, 2));
}

/** A tax percentage: integer 0–100, or blank (null) = tax not set (L5). Undefined when the text is not valid. */
export function parseTaxPercent(text: string): number | null | undefined {
  const t = text.trim();
  if (t === "") return null;
  if (!/^\d{1,3}$/.test(t)) return undefined;
  const n = Number(t);
  return n <= 100 ? n : undefined;
}

/**
 * Common starter items for the B2B presets (MRP-inclusive default prices, tax rate left null per L5 until shopkeeper confirms).
 * Shopkeepers can load these in one tap during onboarding instead of typing items manually.
 */
export const STARTER_ITEMS: Item[] = [
  { name: "atta", aliases: ["aata", "आटा"], unit: "kg", taxRatePercent: null, defaultPaise: 4500, hsn: null },
  { name: "chawal", aliases: ["rice", "चावल"], unit: "kg", taxRatePercent: null, defaultPaise: 6000, hsn: null },
  { name: "cheeni", aliases: ["sugar", "चीनी"], unit: "kg", taxRatePercent: null, defaultPaise: 4800, hsn: null },
  { name: "tel", aliases: ["oil", "तेल"], unit: "l", taxRatePercent: null, defaultPaise: 14000, hsn: null },
  { name: "dal", aliases: ["daal", "दाल"], unit: "kg", taxRatePercent: null, defaultPaise: 13000, hsn: null },
  { name: "doodh", aliases: ["milk", "दूध"], unit: "l", taxRatePercent: null, defaultPaise: 6600, hsn: null },
  { name: "namak", aliases: ["salt", "नमक"], unit: "packet", taxRatePercent: null, defaultPaise: 2800, hsn: null },
  { name: "sabun", aliases: ["soap", "साबुन"], unit: "pc", taxRatePercent: null, defaultPaise: 3500, hsn: null },
];

const VALID_UNITS = new Set(["kg", "g", "l", "ml", "pc", "dozen", "packet", "quintal"]);

/**
 * Parses a CSV or JSON inventory upload into Item[].
 * CSV columns (header optional): name, unit, mrp/price (₹), tax% (optional), hsn (optional).
 * Never invents a tax rate (L5): blank tax stays null.
 */
export function parseInventoryUpload(raw: string): { items: Item[]; skipped: number } {
  const trimmed = raw.trim();
  if (!trimmed) return { items: [], skipped: 0 };

  if (trimmed.startsWith("[")) {
    try {
      const arr = JSON.parse(trimmed) as Record<string, unknown>[];
      if (!Array.isArray(arr)) return { items: [], skipped: 1 };
      const items: Item[] = [];
      let skipped = 0;
      for (const row of arr) {
        const name = String(row.name ?? row.item ?? "").trim();
        if (!name) { skipped++; continue; }
        const rawUnit = String(row.unit ?? "pc").trim().toLowerCase();
        const unit = VALID_UNITS.has(rawUnit) ? rawUnit : "pc";
        const rawPrice = row.mrp ?? row.price ?? row.defaultPrice ?? "";
        const price = String(rawPrice).trim() === "" ? null : parseRupeesToPaise(String(rawPrice));
        const rawTax = row.tax ?? row.gst ?? row.taxRatePercent ?? "";
        const tax = parseTaxPercent(String(rawTax));
        if (tax === undefined) { skipped++; continue; }
        const hsn = row.hsn ? String(row.hsn).trim() || null : null;
        items.push({ name, aliases: [], unit, taxRatePercent: tax, defaultPaise: price, hsn });
      }
      return { items, skipped };
    } catch {
      return { items: [], skipped: 1 };
    }
  }

  const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const items: Item[] = [];
  let skipped = 0;
  for (let i = 0; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    if (i === 0 && /^(name|item|saman|product)$/i.test(cols[0] ?? "")) continue;
    const name = cols[0] ?? "";
    if (!name) { skipped++; continue; }
    const rawUnit = (cols[1] ?? "pc").toLowerCase();
    const unit = VALID_UNITS.has(rawUnit) ? rawUnit : "pc";
    const price = !cols[2] ? null : parseRupeesToPaise(cols[2]);
    const tax = parseTaxPercent(cols[3] ?? "");
    if (tax === undefined) { skipped++; continue; }
    const hsn = cols[4] ? cols[4] : null;
    items.push({ name, aliases: [], unit, taxRatePercent: tax, defaultPaise: price, hsn });
  }
  return { items, skipped };
}
