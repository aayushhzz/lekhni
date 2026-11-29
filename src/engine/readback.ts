// K05 §4. The read-back the shopkeeper hears before a save. The total is formatted from the same number that is saved (S4).
import { formatINR } from "../domain/money";
import { t } from "./replies";
import type { Lang, TaxStatus, Write } from "./types";

/** Total in paise for any write. The same number is read back and saved. */
export function totalOf(w: Write): number {
  return w.kind === "sale" ? w.totalPaise : w.amountPaise;
}

/**
 * @param balancePaise the customer's balance before this write, or null when no customer balance applies.
 * @param low true for a low-confidence command: adds "Pakka?" (K04 §4, K05 §4).
 * @param taxStatus shop tax status; only "regular" shops warn when an item lacks a tax rate (K05 §3).
 */
export function readBackText(lang: Lang, w: Write, balancePaise: number | null, low: boolean, taxStatus: TaxStatus = "regular"): string {
  const pakka = low ? t(lang, "pakka") : "";
  const total = formatINR(totalOf(w));

  if (w.kind === "sale") {
    const items = w.lines.map((l) => `${l.qty} ${l.unit} ${l.itemName}`).join(", ");
    const body =
      w.credit && w.customerName !== null
        ? t(lang, "readback_credit", { pakka, name: w.customerName, balance: formatINR(balancePaise ?? 0), items, total })
        : w.customerName !== null
          ? t(lang, "readback_cash_named", { pakka, name: w.customerName, items, total })
          : t(lang, "readback_cash", { pakka, items, total });
    const taxNote = taxStatus === "regular" && w.lines.some((l) => l.taxRatePercent === null) ? `${t(lang, "tax_not_set")} ` : "";
    return taxNote + body;
  }

  if (w.kind === "payment") {
    return t(lang, "readback_payment", { pakka, name: w.customerName, total, balance: formatINR(balancePaise ?? 0) });
  }

  return t(lang, "readback_undo", {
    who: w.customerName ?? "cash sale",
    total,
    label: t(lang, w.label === "credit" ? "label_credit" : w.label === "cash" ? "label_cash" : "label_payment"),
  });
}
