// K23 §4. Deterministic rule-based floor suggestions (works with zero model).
import { formatINR } from "../domain/money";
import type { Lang } from "../engine/types";
import type { AdvisorMemory, AdvisorSuggestion, ContextPack } from "./types";

function renderOverdueReason(label: string, paise: number, days: number, eligible: boolean, lang: Lang): string {
  const amt = formatINR(paise);
  if (eligible) {
    if (lang === "hi") return `${label} पर ${days} दिन से ${amt} बाकी हैं — याद दिलाने का ड्राफ्ट बनाएं?`;
    if (lang === "hinglish") return `${label} par ${days} din se ${amt} baaki hain — yaad dilane ka draft banayein?`;
    return `${label} is ${days} days overdue on ${amt} — draft a payment reminder?`;
  }
  if (lang === "hi") return `${label} पर ${days} दिन से ${amt} बाकी हैं — रिमाइंडर के लिए फ़ोन नंबर और सहमति जोड़ें।`;
  if (lang === "hinglish") return `${label} par ${days} din se ${amt} baaki hain — reminder ke liye phone aur consent jodein.`;
  return `${label} is ${days} days overdue on ${amt} — add phone & consent to send a reminder.`;
}

function renderShortageReason(dueDate: string, shortfallPaise: number, lang: Lang): string {
  const amt = formatINR(shortfallPaise);
  if (lang === "hi") return `${dueDate} को ${amt} की कमी हो सकती है — किन ग्राहकों से पहले वसूली करें?`;
  if (lang === "hinglish") return `${dueDate} ko ${amt} ki kami ho sakti hai — pehle kis se collection maangein?`;
  return `Potential ${amt} cash shortfall by ${dueDate} — ask which overdue accounts cover it?`;
}

export function sortWithMemory(list: AdvisorSuggestion[], memory?: AdvisorMemory): AdvisorSuggestion[] {
  if (!memory) return [...list].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  const score = (s: AdvisorSuggestion) => {
    const acc = memory.accepted[s.type] ?? 0;
    const dis = memory.dismissed[s.type] ?? 0;
    const penalty = dis >= 3 ? 2 : 0;
    const boost = acc > 0 ? -Math.min(1, acc * 0.25) : 0;
    return s.priority + penalty + boost;
  };
  return [...list].sort((a, b) => score(a) - score(b) || a.id.localeCompare(b.id));
}

export function ruleFloorSuggestions(
  pack: ContextPack,
  lang: Lang = "en",
  memory?: AdvisorMemory,
): AdvisorSuggestion[] {
  const out: AdvisorSuggestion[] = [];

  for (const f of pack.facts) {
    if (f.kind === "cash_shortage" && f.values.status === "short") {
      const dueDate = String(f.values.dueDate);
      const shortfallPaise = Number(f.values.shortfallPaise ?? 0);
      out.push({
        id: `sug:${f.id}`,
        type: "ask",
        factIds: [f.id],
        reason: renderShortageReason(dueDate, shortfallPaise, lang),
        action: { opens: "k20_question", params: { q: lang === "en" ? "Who owes the most?" : "Sabse zyada baaki kiska hai?" } },
        priority: 1,
        source: "rule",
      });
    } else if (f.kind === "overdue") {
      const label = pack.subjectLabels[f.subject] ?? f.subject;
      const paise = Number(f.values.balancePaise ?? 0);
      const days = Number(f.values.daysSincePayment ?? 0);
      const eligible = Boolean(f.values.eligible);
      out.push({
        id: `sug:${f.id}`,
        type: eligible ? "remind" : "collect_phone",
        factIds: [f.id],
        reason: renderOverdueReason(label, paise, days, eligible, lang),
        action: eligible
          ? { opens: "k21_draft", params: { customerId: f.subject } }
          : { opens: "customer_view", params: { customerId: f.subject } },
        priority: eligible ? 2 : 3,
        source: "rule",
      });
    } else if (f.kind === "health_signal" && f.subject === "concentration") {
      const pct = Number(f.values.percent ?? 0);
      const val = formatINR(Number(f.values.valuePaise ?? 0));
      const reason = lang === "hi"
        ? `कुल बकाया का ${pct}% (${val}) एक ही ग्राहक पर है।`
        : lang === "hinglish"
          ? `Total baaki ka ${pct}% (${val}) ek hi client par hai.`
          : `${pct}% of total receivables (${val}) sit with one client.`;
      out.push({
        id: `sug:${f.id}`,
        type: "info",
        factIds: [f.id],
        reason,
        action: { opens: "k20_question", params: { q: lang === "en" ? "Who owes the most?" : "Sabse zyada baaki kiska hai?" } },
        priority: 3,
        source: "rule",
      });
    } else if (f.kind === "tax_not_set") {
      const count = Number(f.values.count ?? 0);
      const reason = lang === "hi"
        ? `कल ${count} बिल आइटम बिना GST दर के बिके — आइटम सूची जांचें।`
        : lang === "hinglish"
          ? `Kal ${count} items bina tax rate ke bike — item table check karein.`
          : `${count} item(s) billed yesterday have no GST rate set — review catalog.`;
      out.push({
        id: `sug:${f.id}`,
        type: "review_item",
        factIds: [f.id],
        reason,
        action: { opens: "item_view", params: {} },
        priority: 4,
        source: "rule",
      });
    } else if (f.kind === "no_commitments") {
      const reason = lang === "hi"
        ? "आने वाले भुगतान जोड़ें ताकि कैश की कमी की जांच हो सके।"
        : lang === "hinglish"
          ? "Upcoming payables daalein to cash shortage check ho sakta hai."
          : "Add upcoming supplier/expense payables to track cash runway.";
      out.push({
        id: `sug:${f.id}`,
        type: "add_commitment",
        factIds: [f.id],
        reason,
        action: { opens: "k22_commitment", params: {} },
        priority: 5,
        source: "rule",
      });
    }
  }

  return sortWithMemory(out, memory);
}
