// K20 §3. Entry point for "talk to your business". Router first; a model may only propose a QueryPlan for a
// question the router did not match, and that plan must pass the closed-set validator. The model never sees the ledger.
import { detectLang } from "../engine/replies";
import type { Customer, Item, Lang } from "../engine/types";
import type { LedgerState } from "../ledger/types";
import type { ModelClient } from "../model/client";
import { resolveModel, ROUTES } from "../model/routing";
import { execute, type Outcome } from "./execute";
import { validatePlan, type QueryPlan } from "./plan";
import { RANGE_NAMES } from "./range";
import { route } from "./route";
import { T } from "./text";

export type AskResult = Outcome | { kind: "not_a_query" };

export interface AskInput {
  state: LedgerState;
  customers: Customer[];
  items: Item[];
  now: string;            // ISO timestamp, passed in (no clock reads here)
  lang?: Lang;
  client?: ModelClient | null;
}

const SYSTEM =
  "You choose one query for a shop's ledger from a fixed list. Reply with JSON only: " +
  "q is one of balance, owed_list, sales_total, payments_total, customer_history, top_customers, item_sales, overdue_list, bill_lookup. " +
  "Add only the fields that query needs (customer, item, number, range, kind, by). Never write an amount or a number in a name.";

const PLAN_SCHEMA = {
  type: "object",
  properties: {
    q: { enum: ["balance", "owed_list", "sales_total", "payments_total", "customer_history", "top_customers", "item_sales", "overdue_list", "bill_lookup"] },
    customer: { type: "string" },
    item: { type: "string" },
    number: { type: "string" },
    range: { enum: [...RANGE_NAMES] },
    kind: { enum: ["cash", "credit", "all"] },
    by: { enum: ["sales", "payments"] },
    limit: { type: "integer" },
  },
  required: ["q"],
  additionalProperties: false,
};

/** Asks the local model for a plan. Any failure (no model, unreachable, timeout, bad JSON, invalid plan) gives null. */
export async function modelPlan(question: string, client: ModelClient | null): Promise<QueryPlan | null> {
  if (client === null) return null;
  try {
    const model = resolveModel("intent", await client.installed());
    if (model === null) return null;
    const reply = await client.chat({ model, system: SYSTEM, user: question, schema: PLAN_SCHEMA, timeoutMs: ROUTES.intent.timeoutMs });
    return validatePlan(JSON.parse(reply));
  } catch {
    return null;
  }
}

export async function ask(question: string, input: AskInput): Promise<AskResult> {
  const lang: Lang = input.lang ?? detectLang(question) ?? "hinglish";
  const r = route(question, input.customers, input.items);
  if (r.kind === "not_a_query") return { kind: "not_a_query" };
  if (r.kind === "clarify") {
    return { kind: "clarify", reason: r.reason, text: T[lang][r.reason === "range" ? "ask_range" : "no_match"] };
  }
  let plan: QueryPlan | null = r.kind === "plan" ? r.plan : null;
  if (plan === null) {
    plan = await modelPlan(question, input.client ?? null);
    if (plan === null) {
      const basic = input.client ? "" : ` ${T[lang].basic_mode}`;
      return { kind: "unsupported", text: `${T[lang].unsupported}${basic}` };
    }
  }
  return execute(plan, { state: input.state, customers: input.customers, items: input.items, now: input.now, lang });
}
