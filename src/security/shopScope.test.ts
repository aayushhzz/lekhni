// K11 §6: a server query without a shop id is rejected. Stub check until the server exists.
import { describe, expect, it } from "vitest";
import { assertShopScoped, findUnscopedQueries, ShopScopeError } from "./shopScope";

describe("shop-id scan (K11 §3, §6 stub)", () => {
  it("passes a structured query that filters by shopId", () => {
    expect(findUnscopedQueries([{ name: "entries.list", filter: { shopId: "shop-1" } }])).toEqual([]);
  });

  it("flags a structured query with no shopId", () => {
    const v = findUnscopedQueries([{ name: "customers.list", filter: { deletedAt: null } }]);
    expect(v).toEqual([{ query: "customers.list", reason: "filter has no shopId" }]);
  });

  it("flags an empty shopId", () => {
    expect(findUnscopedQueries([{ name: "x", filter: { shopId: "  " } }])).toHaveLength(1);
  });

  it("passes SQL that filters by shop_id", () => {
    expect(findUnscopedQueries([{ name: "bills", text: "SELECT * FROM bills WHERE shop_id = ?" }])).toEqual([]);
  });

  it("flags SQL with no shop_id filter", () => {
    const v = findUnscopedQueries([{ name: "all_bills", text: "SELECT * FROM bills" }]);
    expect(v).toEqual([{ query: "all_bills", reason: "SQL text does not filter by shop_id" }]);
  });

  it("flags a query with neither text nor filter", () => {
    expect(findUnscopedQueries([{ name: "mystery" }])).toHaveLength(1);
  });

  it("assertShopScoped throws for an unscoped query", () => {
    expect(() => assertShopScoped({ name: "bad", text: "DELETE FROM customers" })).toThrow(ShopScopeError);
    expect(() => assertShopScoped({ name: "ok", filter: { shopId: "s" } })).not.toThrow();
  });
});
