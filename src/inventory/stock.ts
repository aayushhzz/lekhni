// Pure Automatic Stock & Inventory Deduction Engine.
// Derives live stock per item from openingStock + recorded stock purchases - issued sales bills.
// Cancelled bills automatically restore stock. No Date.now(), no fetch.
import type { Item } from "../engine/types";
import type { LedgerState } from "../ledger/types";
import type { PurchaseBill } from "../purchases/purchases";

export interface StockRow {
  itemName: string;
  unit: string;
  openingQty: number;
  purchasedQty: number;
  soldQty: number;
  availableQty: number;
  status: "ok" | "low" | "out";
}

export interface StockSummary {
  rows: StockRow[];
  lowStockCount: number;
  outOfStockCount: number;
}

const norm = (s: string) => s.trim().toLowerCase();

export function computeLiveStock(opts: {
  items: Item[];
  ledger: LedgerState;
  purchases: PurchaseBill[];
  openingStock?: Record<string, number>;
  lowStockThreshold?: number;
}): StockSummary {
  const threshold = opts.lowStockThreshold ?? 5;
  const opening = opts.openingStock ?? {};

  const byKey = new Map<string, { itemName: string; unit: string; openingQty: number; purchasedQty: number; soldQty: number }>();

  const ensure = (name: string, unit = "pc") => {
    const k = norm(name);
    let row = byKey.get(k);
    if (!row) {
      row = {
        itemName: name.trim(),
        unit,
        openingQty: opening[k] ?? opening[name] ?? 0,
        purchasedQty: 0,
        soldQty: 0,
      };
      byKey.set(k, row);
    }
    return row;
  };

  for (const it of opts.items) {
    ensure(it.name, it.unit);
  }

  for (const p of opts.purchases) {
    if (p.status !== "recorded" || p.category !== "stock") continue;
    for (const l of p.lines) {
      const row = ensure(l.itemName);
      row.purchasedQty += l.qty ?? 1;
    }
  }

  for (const b of opts.ledger.bills) {
    if (b.status !== "issued") continue;
    for (const l of b.lines) {
      const row = ensure(l.itemName, l.unit);
      row.soldQty += l.qty;
    }
  }

  const rows: StockRow[] = [];
  let lowStockCount = 0;
  let outOfStockCount = 0;

  for (const r of byKey.values()) {
    const availableQty = r.openingQty + r.purchasedQty - r.soldQty;
    const status: StockRow["status"] =
      availableQty <= 0 ? "out" : availableQty <= threshold ? "low" : "ok";
    if (status === "out") outOfStockCount++;
    else if (status === "low") lowStockCount++;
    rows.push({
      itemName: r.itemName,
      unit: r.unit,
      openingQty: r.openingQty,
      purchasedQty: r.purchasedQty,
      soldQty: r.soldQty,
      availableQty,
      status,
    });
  }

  rows.sort((a, b) => a.availableQty - b.availableQty || a.itemName.localeCompare(b.itemName));
  return { rows, lowStockCount, outOfStockCount };
}
