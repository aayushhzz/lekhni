import { describe, expect, it } from "vitest";
import { appendEntry, emptyLedger } from "../ledger/ledger";
import { processInboxMessage, speakableInboxBrief, summarizeInboxBatch } from "./inbox";

describe("Universal Financial Inbox (Email & WhatsApp)", () => {
  it("classifies GST purchase bills, UPI credits, and non-financial emails autonomously", () => {
    let ledger = emptyLedger();
    ledger = appendEntry(ledger, {
      id: "e1", shopId: "s1", customerId: "c1", kind: "credit_sale",
      amountPaise: 500000, billId: null, createdAt: "2026-12-01T10:00:00+05:30",
      confirmedByUser: true, source: "text", note: null, reversesEntryId: null,
    });

    const ctx = {
      shopId: "s1",
      shopStateCode: "27",
      ledger,
      customers: [{ id: "c1", name: "Ramesh Builders", aliases: [], phoneLast4: null, lastVisit: null }],
      openCommitments: [],
      existingUtrs: new Set<string>(),
    };

    const gstBill = processInboxMessage({
      id: "m1",
      channel: "email",
      sender: "Havells Distributor <billing@havells.example>",
      subject: "Tax Invoice HD-2026-99",
      body: "GSTIN: 27AABCU9603R1ZM Invoice No: HD-2026-99 Total Amount: Rs. 11,800.00 (18% GST)",
      receivedAt: "2026-12-13T09:30:00+05:30",
    }, ctx);

    const upiAlert = processInboxMessage({
      id: "m2",
      channel: "whatsapp",
      sender: "Bank Alert",
      body: "Credited Rs. 5,000.00 via UPI from Ramesh Builders Ref 432198765432 on 13-12-2026",
      receivedAt: "2026-12-13T10:15:00+05:30",
    }, ctx);

    const noise = processInboxMessage({
      id: "m3",
      channel: "email",
      sender: "newsletter@promo.example",
      subject: "Weekend sale!",
      body: "Click here for 50% off.",
      receivedAt: "2026-12-13T11:00:00+05:30",
    }, ctx);

    expect(gstBill[0].category).toBe("gst_purchase_bill");
    expect(gstBill[0].status).toBe("auto_matched");
    expect(gstBill[0].draftPurchase?.itcEligible).toBe(true);

    expect(upiAlert[0].category).toBe("bank_upi_credit");
    expect(upiAlert[0].status).toBe("auto_matched");
    expect(upiAlert[0].reconciled?.matchedCustomerId).toBe("c1");

    expect(noise[0].category).toBe("ignore");

    const summary = summarizeInboxBatch([...gstBill, ...upiAlert, ...noise]);
    expect(summary.newCount).toBe(2);
    expect(summary.autoMatchedCount).toBe(2);
    expect(summary.matchedCreditsPaise).toBe(500000);
    expect(speakableInboxBrief(summary, "en")).toContain("processed 2 items");
  });
});
