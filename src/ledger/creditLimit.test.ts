import { describe, expect, it } from "vitest";
import { appendEntry, emptyLedger } from "./ledger";
import { checkCreditLimit, computeCustomerAging } from "./creditLimit";

describe("credit limit guardrails & FIFO aging", () => {
  it("buckets unpaid credit sales using FIFO after partial payments", () => {
    let l = emptyLedger();
    l = appendEntry(l, {
      id: "e1", shopId: "s1", customerId: "c1", kind: "credit_sale",
      amountPaise: 50000, billId: null, createdAt: "2026-09-01T10:00:00+05:30",
      confirmedByUser: true, source: "text", note: null, reversesEntryId: null,
    });
    l = appendEntry(l, {
      id: "e2", shopId: "s1", customerId: "c1", kind: "credit_sale",
      amountPaise: 40000, billId: null, createdAt: "2026-11-01T10:00:00+05:30",
      confirmedByUser: true, source: "text", note: null, reversesEntryId: null,
    });
    l = appendEntry(l, {
      id: "e3", shopId: "s1", customerId: "c1", kind: "payment",
      amountPaise: -60000, billId: null, createdAt: "2026-11-15T10:00:00+05:30",
      confirmedByUser: true, source: "text", note: null, reversesEntryId: null,
    });

    const aging = computeCustomerAging(l, "c1", "2026-12-13T10:00:00+05:30");
    // e1 (50000) is fully paid; 10000 from e3 reduces e2 to 30000 (42 days old -> 31-60 bucket)
    expect(aging.totalDuePaise).toBe(30000);
    expect(aging.days31to60).toBe(30000);
    expect(aging.days90Plus).toBe(0);
    expect(aging.oldestUnpaidDays).toBe(42);
  });

  it("flags exceeded credit limit and overdue days", () => {
    let l = emptyLedger();
    l = appendEntry(l, {
      id: "e1", shopId: "s1", customerId: "c1", kind: "credit_sale",
      amountPaise: 80000, billId: null, createdAt: "2026-10-01T10:00:00+05:30",
      confirmedByUser: true, source: "text", note: null, reversesEntryId: null,
    });

    const res = checkCreditLimit(
      l, "c1", 30000,
      { creditLimitPaise: 100000, maxOverdueDays: 30 },
      "2026-12-13T10:00:00+05:30",
    );
    expect(res.status).toBe("exceeded");
    expect(res.reasons).toContain("limit_exceeded");
    expect(res.reasons).toContain("overdue_days_exceeded");
  });
});
