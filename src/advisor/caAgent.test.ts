import { describe, expect, it } from "vitest";
import { computeLine } from "../domain/tax";
import { newSession } from "../engine/engine";
import { issueBill } from "../ledger/ledger";
import { addCommitment, emptyCommitments } from "../problems/commitments";
import { buildPurchaseBill } from "../purchases/purchases";
import { analyzeAsCa, buildCaSnapshot, chatWithCaAgent, reasonLocallyAsCa } from "./caAgent";

describe("CA Financial Agent & Reasoning Chat", () => {
  function sampleSnapshot() {
    let s = newSession(
      { id: "s1", prefix: "ME", taxStatus: "regular" },
      [{ id: "c1", name: "Ramesh Builders", aliases: [], phoneLast4: null, lastVisit: null }],
      [],
      "en",
    );
    const c = computeLine({
      qtyBase: 1, perUnitBase: 1, unitPricePaise: 100000, taxRatePercent: 18, intraState: true, priceIncludesTax: false,
    });
    s = {
      ...s,
      ledger: issueBill(s.ledger, {
        shopId: "s1",
        billId: "b1",
        entryId: "e1",
        prefix: "ME",
        fy: "2026-27",
        kind: "credit",
        customerId: "c1",
        lines: [{
          itemName: "Wire", qty: 1, unit: "pc", qtyBase: 1, perUnitBase: 1,
          unitPricePaise: 100000, taxRatePercent: 18,
          taxablePaise: c.taxablePaise, taxPaise: c.taxPaise, linePaise: c.linePaise,
        }],
        totalPaise: c.linePaise,
        createdAt: "2026-10-01T10:00:00+05:30",
        confirmedByUser: true,
      }),
    };
    const purchases = [
      buildPurchaseBill({
        id: "p1", shopId: "s1", supplierName: "Local Supplier", supplierGstin: null,
        invoiceNumber: "LS-1", invoiceDate: "2026-12-01",
        lines: [{ itemName: "Cable", taxablePaise: 40000, taxRatePercent: 18 }],
        createdAt: "2026-12-01T10:00:00+05:30",
      }),
    ];
    const commitments = addCommitment(
      { role: "owner" },
      emptyCommitments(),
      { label: "Havells", amountPaise: 80000, dueDate: "2026-12-16" },
      "cm1",
      "2026-12-10T10:00:00+05:30",
      true,
    );
    return buildCaSnapshot({
      session: s,
      shopName: "Mehta Electricals",
      regime: "regular",
      purchases,
      commitments,
      cashOnHand: { paise: 30000, asOf: "2026-12-13" },
      creditRules: { c1: { creditLimitPaise: 100000, maxOverdueDays: 30 } },
      nowIso: "2026-12-13T12:00:00+05:30",
    });
  }

  it("produces proactive CA insights for blocked ITC, cash gap, and credit breach", () => {
    const snap = sampleSnapshot();
    const insights = analyzeAsCa(snap, "en");
    const ids = insights.map((i) => i.id);
    expect(ids).toContain("ca-blocked-itc");
    expect(ids).toContain("ca-net-gst");
    expect(ids).toContain("ca-cash-gap");
    expect(ids).toContain("ca-credit-risk");
  });

  it("answers GST and current-state questions with explicit reasoning offline", () => {
    const snap = sampleSnapshot();
    const gstReply = reasonLocallyAsCa("How much GST do I owe and am I losing ITC?", snap);
    expect(gstReply.mode).toBe("local-reasoner");
    expect(gstReply.reasoning.length).toBeGreaterThanOrEqual(2);
    expect(gstReply.answer).toContain("180");
    expect(gstReply.answer).toContain("72");

    const stateReply = reasonLocallyAsCa("What is my current state?", snap);
    expect(stateReply.answer).toContain("Mehta Electricals");
    expect(stateReply.answer).toContain("Receivables");
  });

  it("uses ModelClient when available and falls back on error", async () => {
    const snap = sampleSnapshot();
    const okClient = {
      chat: async () => JSON.stringify({
        reasoning: ["Output GST is 180", "Blocked ITC is 72"],
        answer: "Add Local Supplier GSTIN to save Rs 72 on your Net GST Payable.",
      }),
      embed: async () => [],
      installed: async () => ["deepseek-r1:8b"],
    };
    const llmReply = await chatWithCaAgent("What should I fix?", snap, [], { client: okClient });
    expect(llmReply.mode).toBe("llm");
    expect(llmReply.reasoning).toHaveLength(2);

    const failClient = {
      ...okClient,
      chat: async () => { throw new Error("offline"); },
    };
    const fallbackReply = await chatWithCaAgent("What is my GST?", snap, [], { client: failClient });
    expect(fallbackReply.mode).toBe("local-reasoner");
  });
});
