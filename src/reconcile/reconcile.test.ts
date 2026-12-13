import { describe, expect, it } from "vitest";
import { appendEntry, emptyLedger } from "../ledger/ledger";
import { addCommitment, emptyCommitments, commitmentsOf } from "../problems/commitments";
import {
  parseBankCsv,
  parseUpiText,
  reconcileTransactions,
  speakableReconciliationBrief,
} from "./reconcile";

describe("Bank & UPI statement auto-reconciliation", () => {
  it("parses Indian bank CSV and auto-matches credits, debits, and duplicates", () => {
    const csv = [
      "Date,Narration,UTR,Debit,Credit",
      "12/12/2026,UPI/432198765432/RAMESH BUILDERS/ramesh@okaxis,432198765432,,5000.00",
      "12/12/2026,UPI/432198765432/RAMESH BUILDERS/ramesh@okaxis,432198765432,,5000.00",
      "13/12/2026,NEFT/HAVELLS INDIA/99887766,99887766,8000.00,",
      "13/12/2026,UPI/555111222333/UNKNOWN WALKIN,,,1200.00",
    ].join("\n");

    const txns = parseBankCsv(csv, "2026-12-13");
    expect(txns).toHaveLength(4);

    let ledger = emptyLedger();
    ledger = appendEntry(ledger, {
      id: "e1", shopId: "s1", customerId: "c1", kind: "credit_sale",
      amountPaise: 500000, billId: null, createdAt: "2026-12-01T10:00:00+05:30",
      confirmedByUser: true, source: "text", note: null, reversesEntryId: null,
    });
    const cm = addCommitment(
      { role: "owner" },
      emptyCommitments(),
      { label: "Havells India", amountPaise: 800000, dueDate: "2026-12-16" },
      "cm1",
      "2026-12-10T10:00:00+05:30",
      true,
    );

    const res = reconcileTransactions({
      txns,
      ledger,
      customers: [{ id: "c1", name: "Ramesh Builders", aliases: [], phoneLast4: null, lastVisit: null }],
      openCommitments: commitmentsOf(cm).filter((c) => c.status === "open"),
      existingUtrs: new Set(),
    });

    expect(res.exactCount).toBe(2); // Ramesh credit + Havells debit
    expect(res.duplicateCount).toBe(1); // duplicate 432198765432
    expect(res.unmatchedCount).toBe(1); // UNKNOWN WALKIN
    expect(res.unmatchedCreditsPaise).toBe(120000);
    expect(res.risks.length).toBeGreaterThanOrEqual(2);

    const brief = speakableReconciliationBrief(res, "en");
    expect(brief).toContain("Reconciled 4 bank and UPI entries");
  });

  it("parses pasted UPI/bank SMS lines", () => {
    const sms = [
      "Credited Rs.1,500.00 to A/c XX1234 via UPI from Ramesh Builders Ref 432100112233 on 12-12-2026",
      "Debited Rs 2,500.00 for Local Freight Ref 778899001122 on 13-12-2026",
    ].join("\n");

    const txns = parseUpiText(sms, "2026-12-13");
    expect(txns).toHaveLength(2);
    expect(txns[0].direction).toBe("credit");
    expect(txns[0].amountPaise).toBe(150000);
    expect(txns[0].utr).toBe("432100112233");
    expect(txns[1].direction).toBe("debit");
    expect(txns[1].amountPaise).toBe(250000);
  });
});
