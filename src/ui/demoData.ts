// Pre-seeded realistic multi-day kirana demo workspace for 1-click preview & judging.
// Every ledger entry goes through the real K03 ledger APIs (issueBill / appendEntry) with confirmedByUser: true,
// so all invariants I1–I9 hold from the very first millisecond.
import { newSession } from "../engine/engine";
import type { Customer, Item, Lang, Session } from "../engine/types";
import { appendEntry, issueBill } from "../ledger/ledger";
import type { BillLine } from "../ledger/types";
import type { Profile, Saved } from "./state";

const DEMO_ITEMS: Item[] = [
  { name: "atta", aliases: ["aata", "आटा"], unit: "kg", taxRatePercent: null, defaultPaise: 4500, hsn: null },
  { name: "chawal", aliases: ["rice", "चावल"], unit: "kg", taxRatePercent: null, defaultPaise: 6000, hsn: null },
  { name: "cheeni", aliases: ["sugar", "चीनी"], unit: "kg", taxRatePercent: null, defaultPaise: 4800, hsn: null },
  { name: "tel", aliases: ["oil", "तेल"], unit: "l", taxRatePercent: null, defaultPaise: 14000, hsn: null },
  { name: "dal", aliases: ["daal", "दाल"], unit: "kg", taxRatePercent: null, defaultPaise: 13000, hsn: null },
  { name: "doodh", aliases: ["milk", "दूध"], unit: "l", taxRatePercent: null, defaultPaise: 6600, hsn: null },
  { name: "namak", aliases: ["salt", "नमक"], unit: "packet", taxRatePercent: null, defaultPaise: 2800, hsn: null },
  { name: "sabun", aliases: ["soap", "साबुन"], unit: "pc", taxRatePercent: null, defaultPaise: 3500, hsn: null },
];

const DEMO_CUSTOMERS: Customer[] = [
  { id: "demo-c1", name: "Sharma ji", phoneLast4: "4821", lastVisit: "2026-11-29" },
  { id: "demo-c2", name: "Verma ji", phoneLast4: "9104", lastVisit: "2026-11-28" },
  { id: "demo-c3", name: "Priya", phoneLast4: "3319", lastVisit: "2026-11-29" },
  { id: "demo-c4", name: "Ramesh Yadav", phoneLast4: "7750", lastVisit: "2026-11-27" },
];

function mrpLine(itemName: string, qty: number, unit: string, perUnitBase: number, unitPricePaise: number): BillLine {
  const qtyBase = Math.round(qty * perUnitBase);
  const linePaise = Math.round((qtyBase * unitPricePaise) / perUnitBase);
  return {
    itemName, qty, unit, qtyBase, perUnitBase, unitPricePaise,
    taxRatePercent: null, taxablePaise: linePaise, taxPaise: 0, linePaise,
  };
}

/** Builds a clean, invariant-checked multi-day demo shop with real bills, credit, payments, and an advance. */
export function buildDemoSaved(lang: Lang = "hinglish", todayIso = "2026-11-29"): Saved {
  const shop = { id: "demo-shop-1", prefix: "SK", taxStatus: "unregistered" as const };
  const profile: Profile = {
    name: "Sharma Kirana Store (Demo)",
    address: "Main Market, Sector 14",
    phone: "9876543210",
    gstin: null,
    stateCode: null,
    upiId: "sharmakirana@upi",
  };

  // Compute day-1 and day-2 ISO strings relative to todayIso
  const baseMs = Date.parse(`${todayIso}T10:00:00+05:30`);
  const dayStr = (offsetDays: number, hhmm: string) => {
    const d = new Date(baseMs + offsetDays * 86_400_000 + 330 * 60 * 1000).toISOString().slice(0, 10);
    return `${d}T${hhmm}:00+05:30`;
  };
  const fyOf = (iso: string) => {
    const y = Number(iso.slice(0, 4));
    const m = Number(iso.slice(5, 7));
    const start = m >= 4 ? y : y - 1;
    return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
  };

  let s: Session = newSession(shop, DEMO_CUSTOMERS, DEMO_ITEMS, lang);
  let ledger = s.ledger;

  // 2 days ago: Sharma ji credit ₹270 (2 kg atta ₹90 + 1 kg dal ₹130 + 1 kg cheeni ₹50)
  const d2 = dayStr(-2, "10:15");
  const l1 = [mrpLine("atta", 2, "kg", 1000, 4500), mrpLine("dal", 1, "kg", 1000, 13000), mrpLine("cheeni", 1, "kg", 1000, 4800)];
  ledger = issueBill(ledger, {
    shopId: shop.id, billId: "demo-b1", entryId: "demo-e1", prefix: shop.prefix, fy: fyOf(d2),
    kind: "credit", customerId: "demo-c1", lines: l1, totalPaise: l1.reduce((a, b) => a + b.linePaise, 0),
    createdAt: d2, confirmedByUser: true,
  });

  // Yesterday: Verma ji credit ₹180 (3 kg chawal)
  const d1 = dayStr(-1, "11:30");
  const l2 = [mrpLine("chawal", 3, "kg", 1000, 6000)];
  ledger = issueBill(ledger, {
    shopId: shop.id, billId: "demo-b2", entryId: "demo-e2", prefix: shop.prefix, fy: fyOf(d1),
    kind: "credit", customerId: "demo-c2", lines: l2, totalPaise: 18000,
    createdAt: d1, confirmedByUser: true,
  });

  // Yesterday: Ramesh Yadav paid ₹200 advance
  ledger = appendEntry(ledger, {
    id: "demo-e3", shopId: shop.id, customerId: "demo-c4", kind: "payment", amountPaise: -20000,
    reversesEntryId: null, confirmedByUser: true, billId: null, createdAt: dayStr(-1, "16:20"),
    source: "voice", note: "advance",
  });

  // Today: Sharma ji credit ₹140 (1 l tel), then paid ₹100
  const t1 = dayStr(0, "09:15");
  const l3 = [mrpLine("tel", 1, "l", 1000, 14000)];
  ledger = issueBill(ledger, {
    shopId: shop.id, billId: "demo-b3", entryId: "demo-e4", prefix: shop.prefix, fy: fyOf(t1),
    kind: "credit", customerId: "demo-c1", lines: l3, totalPaise: 14000,
    createdAt: t1, confirmedByUser: true,
  });
  ledger = appendEntry(ledger, {
    id: "demo-e5", shopId: shop.id, customerId: "demo-c1", kind: "payment", amountPaise: -10000,
    reversesEntryId: null, confirmedByUser: true, billId: null, createdAt: dayStr(0, "09:45"),
    source: "voice", note: null,
  });

  // Today: Priya cash sale ₹132 (2 l doodh)
  const t2 = dayStr(0, "10:30");
  const l4 = [mrpLine("doodh", 2, "l", 1000, 6600)];
  ledger = issueBill(ledger, {
    shopId: shop.id, billId: "demo-b4", entryId: "demo-e6", prefix: shop.prefix, fy: fyOf(t2),
    kind: "cash", customerId: "demo-c3", lines: l4, totalPaise: 13200,
    createdAt: t2, confirmedByUser: true,
  });

  s = { ...s, ledger };
  return { session: s, profile };
}
