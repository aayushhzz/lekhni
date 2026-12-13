// K20 §2. The closed set of queries. A plan from a model is accepted only if it matches this file exactly.
import { RANGE_NAMES, type RangeName } from "./range";

export type QueryPlan =
  | { q: "balance"; customer: string }
  | { q: "owed_list"; limit?: number }
  | { q: "sales_total"; range: RangeName; kind?: "cash" | "credit" | "all" }
  | { q: "payments_total"; range: RangeName }
  | { q: "customer_history"; customer: string; range?: RangeName; limit?: number }
  | { q: "top_customers"; range: RangeName; by: "sales" | "payments"; limit?: number }
  | { q: "item_sales"; item: string; range: RangeName }
  | { q: "overdue_list" }
  | { q: "bill_lookup"; number: string };

type Field = "customer" | "item" | "number" | "range" | "kind" | "by" | "limit";
const SPEC: Record<QueryPlan["q"], { required: Field[]; optional: Field[] }> = {
  balance: { required: ["customer"], optional: [] },
  owed_list: { required: [], optional: ["limit"] },
  sales_total: { required: ["range"], optional: ["kind"] },
  payments_total: { required: ["range"], optional: [] },
  customer_history: { required: ["customer"], optional: ["range", "limit"] },
  top_customers: { required: ["range", "by"], optional: ["limit"] },
  item_sales: { required: ["item", "range"], optional: [] },
  overdue_list: { required: [], optional: [] },
  bill_lookup: { required: ["number"], optional: [] },
};

const noDigits = (v: unknown) => typeof v === "string" && v.trim() !== "" && !/\d/.test(v);
const CHECK: Record<Field, (v: unknown) => boolean> = {
  customer: noDigits,
  item: noDigits,
  number: (v) => typeof v === "string" && /^[^\s]+$/.test(v) && /\d/.test(v),
  range: (v) => (RANGE_NAMES as readonly unknown[]).includes(v),
  kind: (v) => v === "cash" || v === "credit" || v === "all",
  by: (v) => v === "sales" || v === "payments",
  limit: (v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 10,
};

/** Returns the plan when it is a closed-set query with only the allowed fields and no amounts; otherwise null. */
export function validatePlan(raw: unknown): QueryPlan | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const q = obj.q;
  if (typeof q !== "string" || !Object.prototype.hasOwnProperty.call(SPEC, q)) return null;
  const spec = SPEC[q as QueryPlan["q"]];
  for (const k of Object.keys(obj)) {
    if (k === "q") continue;
    if (!([...spec.required, ...spec.optional] as string[]).includes(k)) return null;
    if (!CHECK[k as Field](obj[k])) return null;
  }
  if (!spec.required.every((k) => k in obj)) return null;
  return { ...obj } as QueryPlan;
}
