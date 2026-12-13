// K23 §10 checks: pack, rule floor, schema, verifier, fallback, no-write, ranking. Every check uses a fixed `now`.
// Test names and phones are invented.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { appendEntry, emptyLedger } from "../ledger/ledger";
import type { LedgerState, StoredEntry, Bill } from "../ledger/types";
import type { CollectionsState } from "../collections/state";

const NO_COLL: CollectionsState = { events: [] };
import { addCommitment, emptyCommitments, setCommitmentStatus, type CommitmentState } from "../problems/commitments";
import { fakeClient, ModelUnavailable, ollamaClient } from "../model/client";
import { advise, parseReply, validateSuggestion } from "./advise";
import { ADVISOR_CONFIG } from "./config";
import { buildContextPack, nameLookup, type ContextPack } from "./pack";
import { emptyMemory, rankSuggestions, recordOutcome, withoutDismissed } from "./memory";
import { ruleSuggestions, type Suggestion } from "./rules";
import { verify } from "./verify";

const NOW = "2026-12-13T10:00:00+05:30";
const OWNER = { role: "owner" as const };
const CONSENT = { at: "2026-11-01T10:00:00+05:30", recordedBy: "m1" };
type Cust = { id: string; name: string; phone: string | null; consent: { at: string; recordedBy: string } | null; deletedAt: string | null };
const CUST: Cust[] = [
  { id: "c1", name: "Test Ramesh", phone: "+91 90000 00001", consent: CONSENT, deletedAt: null },
  { id: "c2", name: "Test Geeta", phone: "+91 90000 00002", consent: null, deletedAt: null },
  { id: "c3", name: "Test Mohan", phone: null, consent: null, deletedAt: null },
];
const NAMES = nameLookup(CUST);

let n = 0;
function sale(customerId: string, amountPaise: number, createdAt: string, kind: StoredEntry["kind"] = "credit_sale"): StoredEntry {
  n += 1;
  return {
    id: `a${n}`, shopId: "s1", customerId, kind, amountPaise: kind === "payment" ? -amountPaise : amountPaise,
    reversesEntryId: null, confirmedByUser: true, billId: null, createdAt, source: "text", note: null,
  };
}
const ledgerOf = (entries: StoredEntry[]): LedgerState => entries.reduce((s, e) => appendEntry(s, e), emptyLedger());
const OLD = "2026-11-13T10:00:00+05:30";   // 30 days before NOW: overdue at the default threshold

function commit(amountPaise: number, dueDate: string, id = "k1", paid = false): CommitmentState {
  let s = addCommitment(OWNER, emptyCommitments(), { label: "Test tempo bhada", amountPaise, dueDate }, id, NOW, true);
  if (paid) s = setCommitmentStatus(OWNER, s, id, "paid", NOW);
  return s;
}

function pack(state: LedgerState, commitments: CommitmentState = emptyCommitments(), cash: { paise: number; asOf: string } | null = null,
  customers: Cust[] = CUST, items: { name: string; taxRatePercent: number | null }[] = []): ContextPack {
  return buildContextPack(state, customers, items, commitments, NO_COLL, cash, NOW);
}

const idsOf = (p: ContextPack) => p.facts.map((f) => f.id);
const sugg = (p: ContextPack, type: string) => ruleSuggestions(p, NAMES, "en").filter((s) => s.type === type);

describe("context pack (K23 §2)", () => {
  it("a fixed ledger gives exact facts and ids", () => {
    const p = pack(ledgerOf([sale("c1", 50000, OLD)]));
    expect(p.asOf).toBe("2026-12-13");
    expect(p.dropped).toBe(0);
    expect(idsOf(p)).toEqual(["overdue:c1", "health:concentration", "health:dues_age", "health:collections"]);
    expect(p.facts[0]).toMatchObject({
      id: "overdue:c1", kind: "overdue", subject: "c1",
      values: { balancePaise: 50000, daysSincePayment: 30, reminder: "queue" }, evidenceIds: ["c1"], causalNote: false,
    });
    expect(p.facts[1]).toMatchObject({ subject: "c1", values: { status: "act", valuePaise: 50000, basisPaise: 50000 } });
  });

  it("is deterministic: the same input gives a deep-equal pack", () => {
    const state = ledgerOf([sale("c1", 50000, OLD), sale("c2", 20000, OLD)]);
    expect(pack(state)).toEqual(pack(structuredClone(state)));
  });

  it("holds ids only: no name or phone appears in the serialised pack (rule 7)", () => {
    const json = JSON.stringify(pack(ledgerOf([sale("c1", 50000, OLD), sale("c2", 20000, OLD)])));
    for (const c of CUST) {
      expect(json).not.toContain(c.name);
      expect(json).not.toContain("Test");
    }
    expect(json).not.toMatch(/\d{5}\s?\d{5}/);
  });

  it("caps at 40 facts and records the number dropped", () => {
    const many = Array.from({ length: 45 }, (_, i) => ({ id: `m${i}`, name: `Test Shop${i}`, phone: null, consent: null, deletedAt: null }));
    const state = ledgerOf(many.map((c) => sale(c.id, 10000, OLD)));
    const p = pack(state, emptyCommitments(), null, many);
    expect(p.facts.length).toBe(ADVISOR_CONFIG.maxFacts.value);
    expect(p.dropped).toBe(45 + 3 - 40);
  });

  it("cash shortage facts carry the K22 figures and are promise-dependent", () => {
    const p = pack(ledgerOf([sale("c1", 50000, OLD)]), commit(80000, "2026-12-16"), { paise: 20000, asOf: "2026-12-13" });
    const cash = p.facts.find((f) => f.id === "cash:2026-12-16");
    expect(cash).toMatchObject({ kind: "cash", values: { status: "short", needPaise: 80000, havePaise: 20000, shortfallPaise: 60000 }, dependsOnPromise: true });
  });

  it("counts sold lines with no tax rate and no item name (L5)", () => {
    const bill = { status: "issued", lines: [{ itemName: "Test Atta", taxRatePercent: null }, { itemName: "Test Dal", taxRatePercent: 5 }], createdAt: OLD, number: "TST/2026-27/0001", fy: "2026-27", id: "b1", shopId: "s1", customerId: null, totalPaise: 0, entryId: "e1", cancelReason: null } as unknown as Bill;
    const state: LedgerState = { entries: [], bills: [bill] };
    const p = pack(state, emptyCommitments(), null, CUST, [{ name: "Test Dal", taxRatePercent: 5 }]);
    expect(p.facts.find((f) => f.id === "tax:unset")).toMatchObject({ values: { count: 1 } });
    expect(JSON.stringify(p)).not.toContain("Test Atta");
  });

  it("source of the pure modules has no Date.now, fetch, model import or console call", () => {
    for (const f of ["pack.ts", "rules.ts", "verify.ts", "memory.ts", "text.ts", "config.ts"]) {
      const src = readFileSync(new URL(f, import.meta.url), "utf8");
      expect(src, f).not.toMatch(/Date\.now|\bfetch\(|from "\.\.\/model|console\./);
    }
  });
});

describe("rule floor (K23 §4)", () => {
  it("overdue with consent gives remind, citing the overdue fact", () => {
    const [s] = sugg(pack(ledgerOf([sale("c1", 50000, OLD)])), "remind");
    expect(s).toMatchObject({ factIds: ["overdue:c1"], priority: 2, action: { opens: "k21_draft", params: { customerId: "c1" } } });
    expect(s.reason).toContain("Test Ramesh owes ₹500");
    expect(s.reason).toContain("30 days");
  });

  it("overdue without consent gives collect_phone, never remind", () => {
    const p = pack(ledgerOf([sale("c2", 50000, OLD)]));
    expect(sugg(p, "remind")).toEqual([]);
    expect(sugg(p, "collect_phone")[0]).toMatchObject({ factIds: ["overdue:c2"], action: { opens: "customer_view", params: { customerId: "c2" } } });
  });

  it("a short cash figure gives ask, and the unknown one asks for the cash", () => {
    const short = pack(ledgerOf([]), commit(80000, "2026-12-16"), { paise: 20000, asOf: "2026-12-13" });
    expect(sugg(short, "ask")[0]).toMatchObject({ factIds: ["cash:2026-12-16"], action: { opens: "k20_question", params: { dueDate: "2026-12-16" } } });
    expect(sugg(short, "ask")[0].reason).toContain("₹600");
    const unknown = pack(ledgerOf([]), commit(80000, "2026-12-16"), null);
    expect(sugg(unknown, "ask")[0].reason).toContain("₹800");
  });

  it("a shop with no commitments gets no invented due date and no add_commitment hint", () => {
    const p = pack(ledgerOf([sale("c1", 50000, OLD)]));
    const all = ruleSuggestions(p, NAMES, "en");
    expect(all.some((s) => s.type === "add_commitment")).toBe(false);
    expect(all.map((s) => s.reason).join(" ")).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it("an owner who entered commitments before, with none open, gets the add_commitment hint", () => {
    expect(sugg(pack(ledgerOf([]), commit(5000, "2026-12-20", "k1", true)), "add_commitment")).toHaveLength(1);
    expect(sugg(pack(ledgerOf([]), commit(5000, "2026-12-20")), "add_commitment")).toEqual([]);
  });

  it("concentration gives info only when it is watch or act", () => {
    expect(sugg(pack(ledgerOf([sale("c1", 50000, OLD)])), "info")[0]).toMatchObject({ action: { opens: "customer_view", params: { customerId: "c1" } } });
    const four = [...CUST, { id: "c4", name: "Test Dev", phone: null, consent: null, deletedAt: null }];
    const spread = ledgerOf(["c1", "c2", "c3", "c4"].map((id) => sale(id, 10000, "2026-12-12T10:00:00+05:30")));
    expect(sugg(pack(spread, emptyCommitments(), null, four), "info")).toEqual([]);
  });

  it("every floor template in every language passes the verifier", () => {
    const state = ledgerOf([sale("c1", 50000, OLD), sale("c2", 20000, OLD)]);
    const p = pack(state, commit(80000, "2026-12-16"), { paise: 20000, asOf: "2026-12-13" }, CUST, [{ name: "Test Dal", taxRatePercent: null }]);
    for (const lang of ["hinglish", "en", "hi"] as const) {
      const list = ruleSuggestions(p, NAMES, lang);
      expect(list.length, lang).toBeGreaterThanOrEqual(4);
      for (const s of list) expect(verify(s, p, NAMES), `${lang} ${s.id}`).toBeNull();
    }
  });
});

describe("schema check (S3)", () => {
  const p = pack(ledgerOf([sale("c1", 50000, OLD), sale("c2", 20000, OLD)]));
  const good = (over: Record<string, unknown> = {}) => ({
    id: "x1", type: "remind", factIds: ["overdue:c1"], reason: "Test Ramesh owes ₹500, no payment for 30 days.",
    action: { opens: "k21_draft", params: { customerId: "c1" } }, priority: 2, ...over,
  });

  it("accepts a well-formed suggestion", () => {
    expect(validateSuggestion(good(), p)).toMatchObject({ id: "x1", type: "remind", priority: 2 });
  });

  it("drops an unknown fact id, an extra field, an unknown type or action, and a parameter outside its flow", () => {
    expect(validateSuggestion(good({ factIds: ["overdue:zzz"] }), p)).toBeNull();
    expect(validateSuggestion({ ...good(), extra: 1 }, p)).toBeNull();
    expect(validateSuggestion(good({ type: "pay_now" }), p)).toBeNull();
    expect(validateSuggestion(good({ action: { opens: "send_sms", params: {} } }), p)).toBeNull();
    expect(validateSuggestion(good({ action: { opens: "k22_commitment", params: { customerId: "c1" } } }), p)).toBeNull();
    expect(validateSuggestion(good({ priority: 9 }), p)).toBeNull();
  });

  it("drops a type that cites a fact outside its eligibility (K21 §2)", () => {
    const noPhone = pack(ledgerOf([sale("c2", 50000, OLD)]));
    expect(validateSuggestion(good({ factIds: ["overdue:c2"], action: { opens: "k21_draft", params: { customerId: "c2" } } }), noPhone)).toBeNull();
  });

  it("parses a reply with a think block and rejects non-JSON", () => {
    expect(parseReply("<think>hmm</think>{\"suggestions\": []}")).toEqual([]);
    expect(parseReply("not json")).toBeNull();
  });
});

describe("verifier (K23 §6) with a fake model", () => {
  const p = pack(ledgerOf([sale("c1", 50000, OLD)]));
  const cited = (reason: string, factIds = ["overdue:c1"]): Suggestion => ({
    id: "v", type: "remind", factIds, reason, action: { opens: "k21_draft", params: { customerId: "c1" } }, priority: 2,
  });
  const cases: [string, string, string][] = [
    ["a changed number", "Test Ramesh owes ₹600, no payment for 30 days.", "V1"],
    ["a number not in the cited facts", "Test Ramesh owes ₹500 for 2 days.", "V1"],
    ["an invented customer", "Test Sunita owes ₹500, no payment for 30 days.", "V2"],
    ["a date not in the cited facts", "Test Ramesh owes ₹500 since 2026-12-20.", "V2"],
    ["a placeholder", "{name} owes ₹500.", "V2"],
    ["a forbidden status word", "Test Ramesh owes ₹500, approved by the shop.", "V3"],
    ["a threat word", "Test Ramesh owes ₹500, this is a threat.", "V3"],
    ["a borrow or lend word", "Test Ramesh owes ₹500, borrow money to cover it.", "V3"],
    ["a causal claim without a causal note", "Test Ramesh owes ₹500 isliye reminder bhejein.", "V4"],
    ["a prediction", "Test Ramesh owes ₹500 and will pay next week.", "V5"],
    ["a hedge on a fact that is not promise-dependent", "Test Ramesh owes ₹500, ho sakta hai pay na kare.", "V5"],
  ];
  for (const [label, reason, rule] of cases) {
    it(`${label} is rejected (${rule})`, () => {
      expect(verify(cited(reason), p, NAMES)).toBe(rule);
    });
  }

  it("a clean reason passes", () => {
    expect(verify(cited("Test Ramesh owes ₹500, no payment for 30 days."), p, NAMES)).toBeNull();
  });

  it("a rejected model suggestion is replaced by its rule-based version", async () => {
    const floor = ruleSuggestions(p, NAMES, "en").find((s) => s.type === "remind")!;
    const bad = { id: "m1", type: "remind", factIds: ["overdue:c1"], reason: "Test Ramesh owes ₹600, no payment for 30 days.", action: { opens: "k21_draft", params: { customerId: "c1" } }, priority: 2 };
    const client = fakeClient({ installedList: ["qwen3:8b"], reply: () => JSON.stringify({ suggestions: [bad] }) });
    const a = await advise({ pack: p, names: NAMES, lang: "en", memory: emptyMemory(), client });
    expect(a.mode).toBe("model");
    expect(a.dropped).toBe(1);
    expect(a.shown.find((s) => s.type === "remind")).toEqual(floor);
  });

  it("a verified model rephrase replaces its floor version", async () => {
    const good = { id: "m2", type: "remind", factIds: ["overdue:c1"], reason: "Test Ramesh ka ₹500 baaki hai, 30 din se.", action: { opens: "k21_draft", params: { customerId: "c1" } }, priority: 2 };
    const client = fakeClient({ installedList: ["qwen3:8b"], reply: () => JSON.stringify({ suggestions: [good] }) });
    const a = await advise({ pack: p, names: NAMES, lang: "hinglish", memory: emptyMemory(), client });
    expect(a.shown.find((s) => s.type === "remind")?.reason).toBe(good.reason);
    expect(a.dropped).toBe(0);
  });
});

describe("fallback (K23 §5)", () => {
  const p = pack(ledgerOf([sale("c1", 50000, OLD), sale("c2", 20000, OLD)]), commit(80000, "2026-12-16"), { paise: 20000, asOf: "2026-12-13" });
  const floorShown = () => rankSuggestions(ruleSuggestions(p, NAMES, "en"), emptyMemory()).slice(0, ADVISOR_CONFIG.maxShown.value);
  const run = (client: Parameters<typeof advise>[0]["client"]) =>
    advise({ pack: p, names: NAMES, lang: "en", memory: emptyMemory(), client });

  it("no client: basic mode, the rule floor, the rest counted", async () => {
    const a = await run(null);
    expect(a.mode).toBe("basic");
    expect(a.shown).toEqual(floorShown());
    expect(a.more).toBe(ruleSuggestions(p, NAMES, "en").length - 3);
  });

  it("model down: basic mode", async () => {
    const a = await run(fakeClient({ down: true }));
    expect(a.mode).toBe("basic");
    expect(a.shown).toEqual(floorShown());
  });

  it("no installed route model: basic mode", async () => {
    const client = fakeClient({ installedList: ["llama3:8b"], reply: () => "{\"suggestions\": []}" });
    expect((await run(client)).mode).toBe("basic");
  });

  it("invalid JSON twice: one retry, then basic mode", async () => {
    const client = fakeClient({ installedList: ["qwen3:8b"], reply: () => "not json" });
    const a = await run(client);
    expect(a.mode).toBe("basic");
    expect(client.calls.filter((c) => c.kind === "chat")).toHaveLength(2);
  });

  it("invalid JSON once, then a valid reply: the valid one is used", async () => {
    let i = 0;
    const client = fakeClient({ installedList: ["qwen3:8b"], reply: () => (i++ === 0 ? "oops" : "{\"suggestions\": []}") });
    expect((await run(client)).mode).toBe("model");
  });

  it("timeout: basic mode, no error thrown to the owner", async () => {
    const client = fakeClient({
      installedList: ["qwen3:8b"],
      reply: () => { throw new ModelUnavailable("model: request failed or timed out"); },
    });
    expect((await run(client)).mode).toBe("basic");
  });

  it("a non-local model host is refused at construction, so the advisor runs basic", () => {
    expect(() => ollamaClient({ baseUrl: "http://192.168.1.20:11434" })).toThrow(/non-local/);
  });
});

describe("no write and memory (K23 §1 S1, §7)", () => {
  it("advice leaves the ledger, commitments and reminders deep-equal", async () => {
    const state = ledgerOf([sale("c1", 50000, OLD)]);
    const commitments = commit(80000, "2026-12-16");
    const collections = NO_COLL;
    const before = structuredClone({ state, commitments, collections });
    const p = buildContextPack(state, CUST, [], commitments, collections, { paise: 20000, asOf: "2026-12-13" }, NOW);
    await advise({ pack: p, names: NAMES, lang: "en", memory: emptyMemory(), client: null });
    expect({ state, commitments, collections }).toEqual(before);
  });

  it("a dismissed suggestion stays hidden until its inputs change", () => {
    const p = pack(ledgerOf([sale("c1", 50000, OLD)]));
    const remind = ruleSuggestions(p, NAMES, "en").find((s) => s.type === "remind")!;
    const m = recordOutcome(emptyMemory(), remind, "dismissed", p);
    expect(withoutDismissed([remind], p, m)).toEqual([]);
    const changed = pack(ledgerOf([sale("c1", 60000, OLD)]));
    expect(withoutDismissed([remind], changed, m)).toEqual([remind]);
  });

  it("three dismissals in a row move a type down; accepting one moves it up; the facts never change", () => {
    const p = pack(ledgerOf([sale("c1", 50000, OLD), sale("c2", 20000, OLD)]));
    const list = ruleSuggestions(p, NAMES, "en");
    const remind = list.find((s) => s.type === "remind")!;
    const collect = list.find((s) => s.type === "collect_phone")!;
    expect(rankSuggestions(list, emptyMemory()).map((s) => s.type).indexOf("remind"))
      .toBeLessThan(rankSuggestions(list, emptyMemory()).map((s) => s.type).indexOf("collect_phone"));

    let m = emptyMemory();
    for (let i = 0; i < 3; i++) m = recordOutcome(m, { ...remind, factIds: [`x${i}`] }, "dismissed", p);
    const after = rankSuggestions(list, m).map((s) => s.type);
    expect(after.indexOf("remind")).toBeGreaterThan(after.indexOf("collect_phone"));

    const info = { ...collect, id: "info:z", type: "info" as const, priority: 3 };
    const pair = [collect, info].map((s, i) => ({ ...s, id: `t${i}` }));
    const flipped = rankSuggestions(pair, recordOutcome(emptyMemory(), { ...pair[1], type: "info" }, "accepted", p));
    expect(flipped[0].type).toBe("info");
    expect(idsOf(p)).toEqual(idsOf(pack(ledgerOf([sale("c1", 50000, OLD), sale("c2", 20000, OLD)]))));
  });

  it("shows at most three suggestions and counts the rest", async () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ id: `r${i}`, name: `Test Ramesh${i}`, phone: "+91 90000 00009", consent: CONSENT, deletedAt: null }));
    const p = pack(ledgerOf(many.map((c) => sale(c.id, 10000, OLD))), emptyCommitments(), null, many);
    const a = await advise({ pack: p, names: nameLookup(many), lang: "en", memory: emptyMemory(), client: null });
    expect(a.shown).toHaveLength(3);
    expect(a.more).toBe(2);
  });
});
