// K23 §3, §4. The closed suggestion schema and the rule-based floor. The floor is pure: same pack, same output. It works
// with no model. Each rule reads one fact and cites its id. A suggestion only opens an existing flow; it never writes (S1).
import { formatINR } from "../domain/money";
import type { Lang } from "../engine/types";
import { type ContextPack, type Fact } from "./pack";
import { fill, TEXT } from "./text";

export const SUGGESTION_TYPES = ["remind", "ask", "add_commitment", "review_item", "collect_phone", "info"] as const;
export type SuggestionType = (typeof SUGGESTION_TYPES)[number];

export const OPENS = ["k21_draft", "k20_question", "k22_commitment", "item_view", "customer_view"] as const;
export type Opens = (typeof OPENS)[number];

/** The only parameters an action may carry, per flow. Anything else is dropped (S3). */
export const PARAM_KEYS: Record<Opens, readonly string[]> = {
  k21_draft: ["customerId"],
  k20_question: ["dueDate"],
  k22_commitment: [],
  item_view: [],
  customer_view: ["customerId"],
};

export interface Action { opens: Opens; params: Record<string, string> }

export interface Suggestion {
  id: string;
  type: SuggestionType;
  factIds: string[];
  reason: string;                 // one line
  action: Action;
  priority: number;               // 1 (most urgent) to 5
}

/** Which fact kinds and states a type may cite (K21 §2 for remind and collect_phone). Used by the schema check. */
export function typeAllows(type: SuggestionType, facts: Fact[]): boolean {
  if (facts.length === 0) return false;
  switch (type) {
    case "remind": return facts.every((f) => f.kind === "overdue" && f.values.reminder === "queue");
    case "collect_phone": return facts.every((f) => f.kind === "overdue" && f.values.reminder === "no_phone");
    case "ask": return facts.every((f) => f.kind === "cash");
    case "info": return facts.every((f) => f.id === "health:concentration" && (f.values.status === "watch" || f.values.status === "act"));
    case "review_item": return facts.every((f) => f.kind === "tax");
    case "add_commitment": return facts.every((f) => f.kind === "commitment");
  }
}

const str = (v: unknown): string => String(v ?? "");
const num = (v: unknown): number => Number(v ?? 0);
const money = (v: unknown): string => formatINR(num(v));

function make(type: SuggestionType, f: Fact, priority: number, template: string, vars: Record<string, string>, action: Action): Suggestion {
  return { id: `${type}:${f.id}`, type, factIds: [f.id], reason: fill(template, vars), action, priority };
}

/** The floor: one suggestion per fact that calls for one. Sorted by the pack's fact order (kind, then amount). */
export function ruleSuggestions(pack: ContextPack, names: ReadonlyMap<string, string>, lang: Lang): Suggestion[] {
  const T = TEXT[lang];
  const out: Suggestion[] = [];
  for (const f of pack.facts) {
    const v = f.values;
    if (f.kind === "overdue") {
      const vars = { name: names.get(f.subject) ?? "", balance: money(v.balancePaise), days: str(v.daysSincePayment) };
      if (v.reminder === "queue") out.push(make("remind", f, 2, T.remind, vars, { opens: "k21_draft", params: { customerId: f.subject } }));
      if (v.reminder === "no_phone") out.push(make("collect_phone", f, 3, T.collect_phone, vars, { opens: "customer_view", params: { customerId: f.subject } }));
    } else if (f.kind === "cash") {
      if (v.status === "short") {
        out.push(make("ask", f, 1, T.ask_short, { due: str(v.dueDate), shortfall: money(v.shortfallPaise) },
          { opens: "k20_question", params: { dueDate: f.subject } }));
      } else {
        out.push(make("ask", f, 1, T.ask_unknown, { due: str(v.dueDate), need: money(v.needPaise) },
          { opens: "k20_question", params: { dueDate: f.subject } }));
      }
    } else if (f.id === "health:concentration") {
      if ((v.status === "watch" || v.status === "act") && f.subject !== "") {
        out.push(make("info", f, 3, T.info_concentration, { balance: money(v.valuePaise), total: money(v.basisPaise) },
          { opens: "customer_view", params: { customerId: f.subject } }));
      }
    } else if (f.kind === "tax") {
      out.push(make("review_item", f, 4, T.review_item, { count: str(v.count) }, { opens: "item_view", params: {} }));
    } else if (f.kind === "commitment") {
      out.push(make("add_commitment", f, 5, T.add_commitment, {}, { opens: "k22_commitment", params: {} }));
    }
  }
  return out;
}
