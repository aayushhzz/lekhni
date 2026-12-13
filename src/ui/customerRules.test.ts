// K17 §2.2, §2.5, §6.2. Duplicate names, last-payment days, running balances and statement lines.
import { describe, expect, it } from "vitest";
import { addCustomerOutcome, daysSinceLastPayment, runningBalances, statementLines } from "./customerRules";
import type { StoredEntry } from "../ledger/types";

const cust = [{ id: "c1", name: "Ramesh", phone: null, consent: null, shopId: "s", lastVisit: null, phoneLast4: null, deletedAt: null, aliases: [] }] as never;
const ids = () => "new-id";

const e = (id: string, customerId: string, kind: string, amountPaise: number, createdAt: string, extra: Partial<StoredEntry> = {}): StoredEntry =>
  ({ id, customerId, kind, amountPaise, createdAt, ...extra } as unknown as StoredEntry);

describe("addCustomerOutcome (K17 §2.2)", () => {
  it("refuses a blank name", () => {
    expect(addCustomerOutcome(cust, "  ", ids)).toEqual({ kind: "empty" });
  });

  it("reports an existing name with a link to that customer, and adds nothing", () => {
    expect(addCustomerOutcome(cust, "ramesh", ids)).toEqual({ kind: "duplicate", existingId: "c1", name: "ramesh" });
  });

  it("creates a separate khata only on the explicit force path", () => {
    const r = addCustomerOutcome(cust, "Ramesh", ids, true);
    expect(r.kind).toBe("added");
    if (r.kind === "added") expect(r.customer.id).toBe("new-id");
  });
});

describe("daysSinceLastPayment (K17 §2.5)", () => {
  const entries = [
    e("p1", "c1", "payment", -5000, "2026-12-01T10:00:00+05:30"),
    e("p2", "c1", "payment", -2000, "2026-12-10T10:00:00+05:30"),
    e("p3", "c1", "payment", -1000, "2026-12-11T10:00:00+05:30"),
  ];

  it("counts whole days from the newest payment", () => {
    expect(daysSinceLastPayment(entries, "c1", "2026-12-13T10:00:00+05:30")).toBe(2);
  });

  it("ignores a payment that was reversed", () => {
    const rev = [...entries, e("r1", "c1", "reversal", 1000, "2026-12-12T10:00:00+05:30", { reversesEntryId: "p3" })];
    expect(daysSinceLastPayment(rev, "c1", "2026-12-13T10:00:00+05:30")).toBe(3);
  });

  it("is null when the customer never paid", () => {
    expect(daysSinceLastPayment([], "c1", "2026-12-13T10:00:00+05:30")).toBeNull();
  });
});

describe("runningBalances (K17 §6.2)", () => {
  it("shows the balance after each entry of one customer, in paise", () => {
    const entries = [
      e("a", "c1", "credit_sale", 10000, "2026-12-01T10:00:00+05:30"),
      e("b", "c2", "credit_sale", 99900, "2026-12-01T11:00:00+05:30"),
      e("c", "c1", "payment", -4000, "2026-12-02T10:00:00+05:30"),
    ];
    const m = runningBalances(entries, "c1");
    expect(m.get("a")).toBe(10000);
    expect(m.get("c")).toBe(6000);
    expect(m.has("b")).toBe(false);
  });
});

describe("statementLines (K17 §1.3)", () => {
  it("formats date, kind and amount per customer", () => {
    const entries = [
      e("a", "c1", "credit_sale", 10000, "2026-12-01T10:00:00+05:30"),
      e("c", "c1", "payment", -4000, "2026-12-02T10:00:00+05:30"),
    ];
    const lines = statementLines(entries, "c1");
    expect(lines[0]).toMatch(/^2026-12-01 udhaar /);
    expect(lines[1]).toMatch(/^2026-12-02 payment -/);
    expect(lines).toHaveLength(2);
  });
});
