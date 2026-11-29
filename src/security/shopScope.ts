// K11 §3, §6. STUB CHECK: no server exists yet. Flags any server query that does not filter by shop id. It runs on
// query descriptors, so the real server can call it at build time or in its test suite once the queries exist.
export interface ServerQuery {
  name: string;
  /** Raw SQL text, if the query is written as SQL. */
  text?: string;
  /** Structured filter, if the query is built from an object. */
  filter?: Record<string, unknown>;
}

export interface ScopeViolation {
  query: string;
  reason: string;
}

export class ShopScopeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShopScopeError";
  }
}

export function findUnscopedQueries(queries: ServerQuery[]): ScopeViolation[] {
  const out: ScopeViolation[] = [];
  for (const q of queries) {
    if (q.filter !== undefined) {
      const sid = q.filter.shopId;
      if (typeof sid !== "string" || sid.trim() === "") out.push({ query: q.name, reason: "filter has no shopId" });
    } else if (q.text !== undefined) {
      if (!/\bshop_id\b/i.test(q.text)) out.push({ query: q.name, reason: "SQL text does not filter by shop_id" });
    } else {
      out.push({ query: q.name, reason: "query has neither text nor filter" });
    }
  }
  return out;
}

export function assertShopScoped(q: ServerQuery): void {
  const v = findUnscopedQueries([q]);
  if (v.length > 0) throw new ShopScopeError(`${v[0].query}: ${v[0].reason}`);
}
