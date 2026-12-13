// K23 §10. Unit tests for Business Advisor: pack determinism, zero-PII, rule floor, verifier, fallback, ranking.
import { describe, expect, it } from "vitest";
import { emptyLedger, appendEntry } from "../ledger/ledger";
import type { CollectionsState } from "../collections/state";
import { addCommitment, emptyCommitments } from "../problems/commitments";
import { fakeClient } from "../model/client";
import { buildContextPack } from "./pack";
import { ruleFloorSuggestions } from "./rules";
import { verifyModelSuggestions } from "./verify";
import { advise } from "./advise";

const EMPTY_REMINDERS: CollectionsState = { events: [] };

const NOW = "2026-12-13T10:00:00+05:30";
const CUSTOMERS = [
  { id: "c1", name: "Patel Electricals", phoneLast4: "4821", lastVisit: "2026-11-01" },
  { id: "c2", name: "Metro Builders", phoneLast4: "9104", lastVisit: "2026-12-10" },
];
const RECORDS = [
  {
    id: "c1", shopId: "s1", name: "Patel Electricals", phone: "9876544821",
    consent: { at: "2026-10-01T10:00:00+05:30", recordedBy: "owner" },
    deletedAt: null, source: "typed" as const, aliases: [], contactRef: null, whatsappOptIn: null,
  },
];

function seedLedger() {
  let l = emptyLedger();
  l = appendEntry(l, {
    id: "e1", shopId: "s1", customerId: "c1", kind: "credit_sale",
    amountPaise: 4_200_000, createdAt: "2026-11-01T10:00:00+05:30",
    confirmedByUser: true, source: "text", billId: null, note: null, reversesEntryId: null,
  });
  l = appendEntry(l, {
    id: "e2", shopId: "s1", customerId: "c2", kind: "credit_sale",
    amountPaise: 1_000_000, createdAt: "2026-12-10T10:00:00+05:30",
    confirmedByUser: true, source: "text", billId: null, note: null, reversesEntryId: null,
  });
  return l;
}

describe("K23 Business Advisor", () => {
  it("buildContextPack is deterministic and excludes names/phones from facts", () => {
    const ledger = seedLedger();
    const commitments = addCommitment(
      { role: "owner" },
      emptyCommitments(),
      { label: "Havells Distributor", amountPaise: 5_000_000, dueDate: "2026-12-16" },
      "cm1",
      NOW,
      true,
    );
    const input = {
      ledger,
      customers: CUSTOMERS,
      customerRecords: RECORDS,
      items: [],
      commitments,
      reminders: EMPTY_REMINDERS,
      cashOnHand: { paise: 1_500_000, asOf: "2026-12-13" },
      now: NOW,
    };
    const p1 = buildContextPack(input);
    const p2 = buildContextPack(input);
    expect(p1).toEqual(p2);
    const serialised = JSON.stringify(p1.facts);
    expect(serialised).not.toContain("Patel Electricals");
    expect(serialised).not.toContain("9876544821");
    expect(p1.facts.some((f) => f.kind === "cash_shortage")).toBe(true);
    expect(p1.facts.some((f) => f.kind === "overdue")).toBe(true);
  });

  it("ruleFloorSuggestions produces remind when eligible and collect_phone when consent missing", () => {
    const ledger = seedLedger();
    const pWithConsent = buildContextPack({
      ledger, customers: CUSTOMERS, customerRecords: RECORDS, items: [],
      commitments: emptyCommitments(), reminders: EMPTY_REMINDERS, cashOnHand: null, now: NOW,
    });
    const s1 = ruleFloorSuggestions(pWithConsent, "en");
    expect(s1.find((s) => s.factIds[0] === "overdue:c1")?.type).toBe("remind");

    const pNoConsent = buildContextPack({
      ledger, customers: CUSTOMERS, customerRecords: [], items: [],
      commitments: emptyCommitments(), reminders: EMPTY_REMINDERS, cashOnHand: null, now: NOW,
    });
    const s2 = ruleFloorSuggestions(pNoConsent, "en");
    expect(s2.find((s) => s.factIds[0] === "overdue:c1")?.type).toBe("collect_phone");
  });

  it("verifier drops changed numbers, forbidden words, and bad actions, and resolves subject labels", () => {
    const ledger = seedLedger();
    const pack = buildContextPack({
      ledger, customers: CUSTOMERS, customerRecords: RECORDS, items: [],
      commitments: emptyCommitments(), reminders: EMPTY_REMINDERS, cashOnHand: null, now: NOW,
    });
    const { verified, droppedCount } = verifyModelSuggestions([
      // Good: exact ₹42,000 and 42 days
      {
        id: "m1", type: "remind", factIds: ["overdue:c1"],
        reason: "{{c1}} owes ₹42,000 for 42 days — send a reminder?",
        action: { opens: "k21_draft", params: { customerId: "c1" } }, priority: 1,
      },
      // Bad V1: hallucinated amount ₹99,999
      {
        id: "m2", type: "remind", factIds: ["overdue:c1"],
        reason: "{{c1}} owes ₹99,999 for 42 days",
        action: { opens: "k21_draft", params: { customerId: "c1" } }, priority: 1,
      },
      // Bad V3: forbidden word "loan"
      {
        id: "m3", type: "info", factIds: ["overdue:c1"],
        reason: "Take a loan to cover ₹42,000",
        action: { opens: "k20_question", params: {} }, priority: 2,
      },
      // Bad S3: unknown factId
      {
        id: "m4", type: "info", factIds: ["overdue:nonexistent"],
        reason: "Unknown",
        action: { opens: "k20_question", params: {} }, priority: 2,
      },
    ], pack);
    expect(droppedCount).toBe(3);
    expect(verified).toHaveLength(1);
    expect(verified[0].reason).toContain("Patel Electricals");
    expect(verified[0].reason).toContain("₹42,000");
  });

  it("advise uses deepseek-r1:8b when installed and falls back to basic mode when model is down", async () => {
    const ledger = seedLedger();
    const pack = buildContextPack({
      ledger, customers: CUSTOMERS, customerRecords: RECORDS, items: [],
      commitments: emptyCommitments(), reminders: EMPTY_REMINDERS, cashOnHand: null, now: NOW,
    });

    const down = await advise(pack, { client: null, lang: "en" });
    expect(down.mode).toBe("basic");
    expect(down.suggestions.length).toBeGreaterThan(0);

    const upClient = fakeClient({
      installedList: ["deepseek-r1:8b", "qwen3:8b"],
      reply: async () => "<think>checking overdue</think>" + JSON.stringify({
        suggestions: [{
          id: "ai1", type: "remind", factIds: ["overdue:c1"],
          reason: "{{c1}} is 42 days overdue on ₹42,000 — send reminder?",
          action: { opens: "k21_draft", params: { customerId: "c1" } }, priority: 1,
        }],
      }),
    });
    const up = await advise(pack, { client: upClient, lang: "en" });
    expect(up.mode).toBe("model");
    expect(up.modelUsed).toBe("deepseek-r1:8b");
    expect(up.suggestions[0].source).toBe("model");
    expect(up.suggestions[0].reason).toContain("Patel Electricals");
  });
});
