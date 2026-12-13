// K22 §4. Alert text is built from fixed templates. Every number comes from the Alert object, formatted once here.
// Names are for the shopkeeper's own screen only; nothing here logs (K11). No "guaranteed", "approved" or "submitted".
import { formatINR } from "../domain/money";
import { t } from "../engine/replies";
import type { Lang } from "../engine/types";
import type { Alert, Hint } from "./detect";

export function renderAlert(a: Alert, names: Map<string, string>, lang: Lang): string {
  const money = (p: number) => formatINR(p);
  if (a.code === "overdue") {
    return t(lang, "problem_overdue", {
      name: names.get(a.customerId) ?? "", balance: money(a.balancePaise), days: String(a.daysSincePayment),
    });
  }
  if (a.status === "unknown") {
    return t(lang, "problem_shortage_unknown", { due: a.dueDate, need: money(a.needPaise) });
  }
  const lines = [t(lang, "problem_shortage_short", {
    due: a.dueDate, shortfall: money(a.shortfallPaise), need: money(a.needPaise), have: money(a.havePaise),
    cash: money(a.cashOnHandPaise), promised: money(a.promisesPaise),
  })];
  if (a.cashStale) lines.push(t(lang, "problem_cash_old", { asOf: a.cashAsOf }));
  if (a.cover.length > 0) {
    const list = a.cover
      .map((c) => t(lang, "owed_item", { name: names.get(c.customerId) ?? "", balance: money(c.balancePaise) }))
      .join(", ");
    lines.push(t(lang, "problem_cover", { list }));
  }
  return lines.join(" ");
}

export function renderHint(h: Hint, lang: Lang): string {
  return t(lang, "problem_no_commitments");
}
