import { describe, expect, it } from "vitest";
import { appendEntry, emptyLedger } from "../ledger/ledger";
import { buildFollowupPlan, speakableFollowupPlan } from "./followupAgent";

describe("Client Follow-Up Agent", () => {
  it("prioritizes broken promises and >60d overdue customers with escalation drafts", () => {
    let l = emptyLedger();
    l = appendEntry(l, {
      id: "e1", shopId: "s1", customerId: "c1", kind: "credit_sale",
      amountPaise: 120000, billId: null, createdAt: "2026-09-15T10:00:00+05:30",
      confirmedByUser: true, source: "text", note: null, reversesEntryId: null,
    });
    l = appendEntry(l, {
      id: "e2", shopId: "s1", customerId: "c2", kind: "credit_sale",
      amountPaise: 50000, billId: null, createdAt: "2026-12-05T10:00:00+05:30",
      confirmedByUser: true, source: "text", note: null, reversesEntryId: null,
    });

    const plan = buildFollowupPlan({
      shopName: "Mehta Electricals",
      upiId: "mehta@okaxis",
      ledger: l,
      customers: [
        { id: "c1", name: "Ramesh Builders", aliases: [], phoneLast4: null, lastVisit: null },
        { id: "c2", name: "Suresh Traders", aliases: [], phoneLast4: null, lastVisit: null },
      ],
      collections: { events: [] },
      creditRules: { c1: { creditLimitPaise: 100000, maxOverdueDays: 30 } },
      nowIso: "2026-12-13T12:00:00+05:30",
      lang: "en",
    });

    expect(plan.tasks).toHaveLength(2);
    expect(plan.urgentCount).toBe(1);
    expect(plan.tasks[0].customerId).toBe("c1");
    expect(plan.tasks[0].tone).toBe("statement_escalation");
    expect(plan.tasks[0].recommendStatementPdf).toBe(true);
    expect(plan.tasks[0].draftMessage).toContain("mehta@okaxis");
    expect(speakableFollowupPlan(plan, "en")).toContain("Ramesh Builders");
  });
});
