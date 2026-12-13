// Pre-seeded realistic multi-week demo workspaces for 3 Indian SMB presets (Trader, Service, Retail).
// Every ledger entry goes through K03 APIs (issueBill / appendEntry) with confirmedByUser: true.
import { computeLine } from "../domain/tax";
import { perUnitBase } from "../domain/units";
import { newSession } from "../engine/engine";
import type { Customer, Lang, Session } from "../engine/types";
import { appendEntry, issueBill } from "../ledger/ledger";
import type { BillLine } from "../ledger/types";
import { addCommitment, emptyCommitments } from "../problems/commitments";
import type { CustomerRecord } from "../shop/shop";
import { BUSINESS_PRESETS } from "./presets";
import type { BusinessType, Saved } from "./state";
import { buildPurchaseBill, type PurchaseBill } from "../purchases/purchases";
import type { CustomerCreditRule } from "../ledger/creditLimit";

function makeLine(
  itemName: string,
  qty: number,
  unit: string,
  _perUnitBase: number,
  unitPricePaise: number,
  taxRatePercent: number | null = null,
): BillLine {
  const base = perUnitBase(unit) ?? 1;
  const qtyBase = Math.round(qty * base);
  const c = computeLine({
    qtyBase, perUnitBase: base, unitPricePaise, taxRatePercent, intraState: true, priceIncludesTax: false,
  });
  return {
    itemName, qty, unit, qtyBase, perUnitBase: base, unitPricePaise,
    taxRatePercent, taxablePaise: c.taxablePaise, taxPaise: c.taxPaise, linePaise: c.linePaise,
  };
}

const sumLines = (lines: readonly BillLine[]) => lines.reduce((a, b) => a + b.linePaise, 0);

function makeRecord(
  id: string,
  shopId: string,
  name: string,
  phone: string | null,
  consentAt: string | null,
): CustomerRecord {
  return {
    id, shopId, name, phone,
    consent: phone && consentAt ? { at: consentAt, recordedBy: "owner" } : null,
    deletedAt: null, source: "typed", aliases: [], contactRef: null, whatsappOptIn: null,
  };
}

/** Builds a realistic, invariant-checked demo workspace for any of the 3 SMB presets. */
export function buildDemoSaved(
  lang: Lang = "en",
  todayIso = "2026-12-13",
  businessType: BusinessType = "trader",
): Saved {
  const preset = BUSINESS_PRESETS[businessType];
  const baseMs = Date.parse(`${todayIso}T10:00:00+05:30`);
  const dayStr = (offsetDays: number, hhmm: string) => {
    const d = new Date(baseMs + offsetDays * 86_400_000 + 330 * 60 * 1000).toISOString().slice(0, 10);
    return `${d}T${hhmm}:00+05:30`;
  };
  const dateOnly = (offsetDays: number) => dayStr(offsetDays, "10:00").slice(0, 10);
  const fyOf = (iso: string) => {
    const y = Number(iso.slice(0, 4));
    const m = Number(iso.slice(5, 7));
    const start = m >= 4 ? y : y - 1;
    return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
  };

  const customersByType: Record<BusinessType, Customer[]> = {
    trader: [
      { id: "demo-c1", name: "Patel Contractors", phoneLast4: "4821", lastVisit: dateOnly(-42) },
      { id: "demo-c2", name: "Metro Builders", phoneLast4: "9104", lastVisit: dateOnly(-1) },
      { id: "demo-c3", name: "Surya Infra", phoneLast4: "3319", lastVisit: dateOnly(-35) },
      { id: "demo-c4", name: "Kulkarni Hardware", phoneLast4: "7750", lastVisit: dateOnly(0) },
    ],
    service: [
      { id: "demo-c1", name: "Kiran Events", phoneLast4: "5512", lastVisit: dateOnly(-38) },
      { id: "demo-c2", name: "Nova Retail", phoneLast4: "8840", lastVisit: dateOnly(-1) },
      { id: "demo-c3", name: "Greenfield Realty", phoneLast4: "2190", lastVisit: dateOnly(-33) },
      { id: "demo-c4", name: "Urban Cafe", phoneLast4: "6401", lastVisit: dateOnly(0) },
    ],
    retail: [
      { id: "demo-c1", name: "Sharma ji", phoneLast4: "4821", lastVisit: dateOnly(-36) },
      { id: "demo-c2", name: "Verma ji", phoneLast4: "9104", lastVisit: dateOnly(-1) },
      { id: "demo-c3", name: "Priya", phoneLast4: "3319", lastVisit: dateOnly(0) },
      { id: "demo-c4", name: "Ramesh Yadav", phoneLast4: "7750", lastVisit: dateOnly(-1) },
    ],
  };

  const customers = customersByType[businessType];
  let s: Session = newSession(preset.shop, customers, preset.items, lang);
  let ledger = s.ledger;

  const customerRecords: CustomerRecord[] = [
    makeRecord("demo-c1", preset.shop.id, customers[0].name, `987650${customers[0].phoneLast4}`, dayStr(-45, "09:00")),
    makeRecord("demo-c2", preset.shop.id, customers[1].name, `987650${customers[1].phoneLast4}`, dayStr(-20, "09:00")),
    makeRecord("demo-c3", preset.shop.id, customers[2].name, null, null),
    makeRecord("demo-c4", preset.shop.id, customers[3].name, `987650${customers[3].phoneLast4}`, dayStr(-10, "09:00")),
  ];

  let commitments = emptyCommitments();
  let cashOnHandPaise = 1_500_000;

  if (businessType === "trader") {
    const d42 = dayStr(-42, "11:20");
    const l1 = [makeLine("wire", 20, "packet", 1, 145000, 18), makeLine("mcb", 40, "pc", 1, 32500, 18)];
    ledger = issueBill(ledger, {
      shopId: preset.shop.id, billId: "demo-b1", entryId: "demo-e1", prefix: preset.shop.prefix, fy: fyOf(d42),
      kind: "credit", customerId: "demo-c1", lines: l1, totalPaise: l1.reduce((a, b) => a + b.linePaise, 0),
      createdAt: d42, confirmedByUser: true,
    });

    const d35 = dayStr(-35, "14:10");
    const l2 = [makeLine("fan", 10, "pc", 1, 240000, 18)];
    ledger = issueBill(ledger, {
      shopId: preset.shop.id, billId: "demo-b2", entryId: "demo-e2", prefix: preset.shop.prefix, fy: fyOf(d35),
      kind: "credit", customerId: "demo-c3", lines: l2, totalPaise: sumLines(l2),
      createdAt: d35, confirmedByUser: true,
    });

    const d1 = dayStr(-1, "12:15");
    const l3 = [makeLine("led", 80, "pc", 1, 19500, 12), makeLine("tape", 10, "dozen", 1, 24000, null)];
    ledger = issueBill(ledger, {
      shopId: preset.shop.id, billId: "demo-b3", entryId: "demo-e3", prefix: preset.shop.prefix, fy: fyOf(d1),
      kind: "credit", customerId: "demo-c2", lines: l3, totalPaise: sumLines(l3),
      createdAt: d1, confirmedByUser: true,
    });
    ledger = appendEntry(ledger, {
      id: "demo-e4", shopId: preset.shop.id, customerId: "demo-c2", kind: "payment", amountPaise: -1_000_000,
      reversesEntryId: null, confirmedByUser: true, billId: null, createdAt: dayStr(-1, "17:30"),
      source: "text", note: "NEFT part payment",
    });

    const t0 = dayStr(0, "09:40");
    const l4 = [makeLine("pipe", 100, "pc", 1, 9500, 18)];
    ledger = issueBill(ledger, {
      shopId: preset.shop.id, billId: "demo-b4", entryId: "demo-e5", prefix: preset.shop.prefix, fy: fyOf(t0),
      kind: "cash", customerId: "demo-c4", lines: l4, totalPaise: sumLines(l4),
      createdAt: t0, confirmedByUser: true,
    });

    commitments = addCommitment(
      { role: "owner" },
      commitments,
      { label: "Havells Distributor Bill", amountPaise: 5_000_000, dueDate: dateOnly(3) },
      "cm-1",
      dayStr(-2, "10:00"),
      true,
    );
    cashOnHandPaise = 1_500_000;
  } else if (businessType === "service") {
    const d38 = dayStr(-38, "11:00");
    const l1 = [makeLine("standee", 10, "pc", 1, 220000, 18), makeLine("install", 2, "pc", 1, 250000, 18)];
    ledger = issueBill(ledger, {
      shopId: preset.shop.id, billId: "demo-b1", entryId: "demo-e1", prefix: preset.shop.prefix, fy: fyOf(d38),
      kind: "credit", customerId: "demo-c1", lines: l1, totalPaise: sumLines(l1),
      createdAt: d38, confirmedByUser: true,
    });
    const d33 = dayStr(-33, "15:30");
    const l2 = [makeLine("banner", 10, "pc", 1, 150000, 18)];
    ledger = issueBill(ledger, {
      shopId: preset.shop.id, billId: "demo-b2", entryId: "demo-e2", prefix: preset.shop.prefix, fy: fyOf(d33),
      kind: "credit", customerId: "demo-c3", lines: l2, totalPaise: sumLines(l2),
      createdAt: d33, confirmedByUser: true,
    });
    const d1 = dayStr(-1, "16:00");
    const l3 = [makeLine("design", 2, "pc", 1, 300000, 18), makeLine("cards", 10, "packet", 1, 85000, 12)];
    ledger = issueBill(ledger, {
      shopId: preset.shop.id, billId: "demo-b3", entryId: "demo-e3", prefix: preset.shop.prefix, fy: fyOf(d1),
      kind: "credit", customerId: "demo-c2", lines: l3, totalPaise: sumLines(l3),
      createdAt: d1, confirmedByUser: true,
    });
    ledger = appendEntry(ledger, {
      id: "demo-e4", shopId: preset.shop.id, customerId: "demo-c2", kind: "payment", amountPaise: -600_000,
      reversesEntryId: null, confirmedByUser: true, billId: null, createdAt: dayStr(-1, "18:10"),
      source: "text", note: "UPI advance",
    });

    commitments = addCommitment(
      { role: "owner" },
      commitments,
      { label: "Studio Rent & Printer EMI", amountPaise: 3_500_000, dueDate: dateOnly(2) },
      "cm-1",
      dayStr(-3, "10:00"),
      true,
    );
    cashOnHandPaise = 1_200_000;
  } else {
    const d36 = dayStr(-36, "10:15");
    const l1 = [makeLine("atta", 20, "kg", 1000, 4500), makeLine("dal", 10, "kg", 1000, 13000)];
    ledger = issueBill(ledger, {
      shopId: preset.shop.id, billId: "demo-b1", entryId: "demo-e1", prefix: preset.shop.prefix, fy: fyOf(d36),
      kind: "credit", customerId: "demo-c1", lines: l1, totalPaise: 220_000,
      createdAt: d36, confirmedByUser: true,
    });
    const d1 = dayStr(-1, "11:30");
    const l2 = [makeLine("chawal", 5, "kg", 1000, 6000), makeLine("tel", 2, "l", 1000, 14000)];
    ledger = issueBill(ledger, {
      shopId: preset.shop.id, billId: "demo-b2", entryId: "demo-e2", prefix: preset.shop.prefix, fy: fyOf(d1),
      kind: "credit", customerId: "demo-c2", lines: l2, totalPaise: 58_000,
      createdAt: d1, confirmedByUser: true,
    });
    ledger = appendEntry(ledger, {
      id: "demo-e3", shopId: preset.shop.id, customerId: "demo-c4", kind: "payment", amountPaise: -20_000,
      reversesEntryId: null, confirmedByUser: true, billId: null, createdAt: dayStr(-1, "16:20"),
      source: "voice", note: "advance",
    });
    const t0 = dayStr(0, "10:30");
    const l3 = [makeLine("doodh", 2, "l", 1000, 6600)];
    ledger = issueBill(ledger, {
      shopId: preset.shop.id, billId: "demo-b3", entryId: "demo-e4", prefix: preset.shop.prefix, fy: fyOf(t0),
      kind: "cash", customerId: "demo-c3", lines: l3, totalPaise: 13_200,
      createdAt: t0, confirmedByUser: true,
    });

    commitments = addCommitment(
      { role: "owner" },
      commitments,
      { label: "Wholesale Ration Supply", amountPaise: 400_000, dueDate: dateOnly(3) },
      "cm-1",
      dayStr(-1, "10:00"),
      true,
    );
    cashOnHandPaise = 180_000;
  }

  s = { ...s, ledger };
  const purchases: PurchaseBill[] = [
    buildPurchaseBill({
      id: "demo-pur-1",
      shopId: preset.shop.id,
      supplierName: businessType === "service" ? "3M Vinyl Distributors" : businessType === "retail" ? "Metro Cash & Carry" : "Havells India Dist.",
      supplierGstin: "27AABCU9603R1ZM",
      invoiceNumber: "SUP-2041",
      invoiceDate: dateOnly(-4),
      category: "stock",
      shopStateCode: preset.profile.stateCode,
      lines: [{ itemName: "Stock Purchase", hsn: "8536", taxablePaise: 1_500_000, taxRatePercent: 18 }],
      createdAt: dayStr(-4, "11:00"),
    }),
    buildPurchaseBill({
      id: "demo-pur-2",
      shopId: preset.shop.id,
      supplierName: "Local Freight & Packaging",
      supplierGstin: null,
      invoiceNumber: "LFP-88",
      invoiceDate: dateOnly(-2),
      category: "expense",
      shopStateCode: preset.profile.stateCode,
      lines: [{ itemName: "Packing & Transport", hsn: "9965", taxablePaise: 250_000, taxRatePercent: 18 }],
      createdAt: dayStr(-2, "16:00"),
    }),
  ];

  const creditRules: Record<string, CustomerCreditRule> = {
    "demo-c1": { creditLimitPaise: 1_500_000, maxOverdueDays: 30 },
  };

  return {
    session: s,
    profile: preset.profile,
    customerRecords,
    businessType,
    commitments,
    cashOnHand: { paise: cashOnHandPaise, asOf: todayIso },
    reminders: { events: [] },
    dismissedAlertIds: [],
    advisorMemory: { byType: {}, bySubject: {}, dismissed: {} },
    purchases,
    creditRules,
  };
}
