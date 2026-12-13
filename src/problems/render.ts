// K22 §4. Alert text is built from fixed templates. Every number comes from the Alert object, formatted once here.
// Names are for the shopkeeper's own screen only; nothing here logs (K11). No "guaranteed", "approved" or "submitted".
import { formatINR } from "../domain/money";
import { t } from "../engine/replies";
import type { Lang } from "../engine/types";
import { presentAlerts, type Alert, type Detection, type Hint, type OverdueAlert, type ShortageAlert } from "./detect";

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

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** K22 §3c/§5: the problem list. At most `maxShown` alerts (most severe first), then a count of the rest. Read-only. */
export function problemListHtml(d: Detection, names: Map<string, string>, lang: Lang): string {
  const { shown, more } = presentAlerts(d.alerts, {});
  if (shown.length === 0) {
    const hint = d.hints.length > 0 ? renderHint(d.hints[0], lang) : t(lang, "problem_none");
    return `<div class="panel intel-card problem-panel"><p class="empty-note">${esc(hint)}</p></div>`;
  }
  const rows = shown.map((a) => {
    const action = a.code === "overdue"
      ? `<button type="button" class="btn-secondary" data-act="draft-reminder" data-id="${esc(a.customerId)}">${esc(t(lang, "problem_action_draft"))}</button>`
      : "";
    return `<li class="problem-row ${a.severity}">
      <p>${esc(renderAlert(a, names, lang))}</p>
      ${action}
    </li>`;
  }).join("");
  const count = more > 0 ? `<p class="problem-more">${esc(t(lang, "problem_more", { count: String(more) }))}</p>` : "";
  return `<div class="panel intel-card problem-panel">
    <ul class="problem-list" aria-label="Problems">${rows}</ul>
    ${count}
  </div>`;
}

/** K22 §6: the five demo steps. Each step's status comes from the live data, so nothing is scripted. */
export function demoStepsHtml(args: { salesPaise: number; detection: Detection; names: Map<string, string>; lang: Lang }): string {
  const { salesPaise, detection, names, lang } = args;
  const shortage = detection.alerts.find((a): a is ShortageAlert => a.code === "cash_shortage");
  const topOverdue = detection.alerts.find((a): a is OverdueAlert => a.code === "overdue");
  const detectStatus = detection.alerts.length === 0
    ? "No problems right now."
    : `${detection.alerts.length} alert${detection.alerts.length === 1 ? "" : "s"}${shortage?.status === "short" ? `: cash short by ${formatINR(shortage.shortfallPaise)} on ${shortage.dueDate}` : ""}.`;
  const actStatus = topOverdue
    ? `Reminder draft for ${names.get(topOverdue.customerId) ?? ""}. Nothing is sent until you tap approve.`
    : "No overdue customer to remind.";
  const actBtn = topOverdue
    ? `<button type="button" class="btn-secondary" data-act="draft-reminder" data-id="${esc(topOverdue.customerId)}">${esc(t(lang, "problem_action_draft"))}</button>`
    : "";
  const steps: { title: string; status: string; action: string }[] = [
    { title: "Morning briefing", status: `Yesterday's sales ${formatINR(salesPaise)}.`, action: "" },
    { title: "Ask", status: `Say or type: "Sabse zyada udhaar kiska hai?"`, action: "" },
    { title: "Record", status: `Sample sale, then read back and confirm.`,
      action: `<button type="button" class="btn-secondary" data-act="demo-script">Try sample sale</button>` },
    { title: "Detect", status: detectStatus, action: "" },
    { title: "Act", status: actStatus, action: actBtn },
  ];
  const items = steps.map((s, i) => `<li class="demo-step">
      <span class="demo-num">${i + 1}</span>
      <div><strong>${esc(s.title)}</strong><p>${esc(s.status)}</p>${s.action}</div>
    </li>`).join("");
  return `<div class="panel intel-card demo-panel">
    <div class="panel-head"><h2>Demo: 5 steps</h2></div>
    <ul class="demo-steps">${items}</ul>
  </div>`;
}
