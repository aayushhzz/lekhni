// K20 §7 checks: router phrasings, writes routed away, clarify rules, exact figures, reversals, reconciliation,
// property vs K19 and K03, read-only, purity, and the model guard (fake transport only).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildBriefing } from "../briefing/briefing";
import { balance, appendEntry, emptyLedger, reverseEntry } from "../ledger/ledger";
import type { LedgerState } from "../ledger/types";
import { fakeClient, ModelUnavailable, ollamaClient } from "../model/client";
import { ask, type AskResult } from "./ask";
import { execute, type Answer } from "./execute";
import { validatePlan, type QueryPlan } from "./plan";
import { resolveRange } from "./range";
import { route } from "./route";
import { T } from "./text";
import { CUSTOMERS, fixtureInput, fixtureLedger, ITEMS, NOW } from "./testkit";

const answerOf = (r: AskResult): Answer => {
  if (r.kind !== "answer") throw new Error(`expected an answer, got ${r.kind}`);
  return r.answer;
};

const planFor = (q: string): QueryPlan => {
  const r = route(q, CUSTOMERS, ITEMS);
  if (r.kind !== "plan") throw new Error(`no plan for "${q}": ${r.kind}`);
  return r.plan;
};

/** Sum of the amounts behind an answer's entry evidence, by stored sign. */
const evidenceSum = (state: LedgerState, a: Answer): number => {
  const ids = new Set(a.evidence.flatMap((e) => ("entryId" in e ? [e.entryId] : [])));
  return state.entries.filter((e) => ids.has(e.id)).reduce((s, e) => s + e.amountPaise, 0);
};

describe("date ranges (K20 §2)", () => {
  it("are IST, start inclusive, end exclusive, weeks start Monday", () => {
    expect(resolveRange("today", "2026-12-16")).toEqual({ from: "2026-12-16", to: "2026-12-17" });
    expect(resolveRange("yesterday", "2026-12-16")).toEqual({ from: "2026-12-15", to: "2026-12-16" });
    expect(resolveRange("this_week", "2026-12-16")).toEqual({ from: "2026-12-14", to: "2026-12-21" });
    expect(resolveRange("last_week", "2026-12-16")).toEqual({ from: "2026-12-07", to: "2026-12-14" });
    expect(resolveRange("this_month", "2026-12-16")).toEqual({ from: "2026-12-01", to: "2027-01-01" });
    expect(resolveRange("last_month", "2026-12-16")).toEqual({ from: "2026-11-01", to: "2026-12-01" });
  });
});

describe("closed set of plans (K20 §2)", () => {
  it("accepts a plan with only its own fields", () => {
    expect(validatePlan({ q: "balance", customer: "Ramesh Sharma" })).toEqual({ q: "balance", customer: "Ramesh Sharma" });
    expect(validatePlan({ q: "sales_total", range: "this_week", kind: "credit" })).not.toBeNull();
  });
  it("rejects an extra field, an amount, a number in a name, an unknown query and a bad range", () => {
    expect(validatePlan({ q: "balance", customer: "Ramesh", amountPaise: 500 })).toBeNull();
    expect(validatePlan({ q: "owed_list", minPaise: 100 })).toBeNull();
    expect(validatePlan({ q: "balance", customer: "Ramesh 300" })).toBeNull();
    expect(validatePlan({ q: "run_sql", sql: "select 1" })).toBeNull();
    expect(validatePlan({ q: "sales_total", range: "next_year" })).toBeNull();
    expect(validatePlan({ q: "sales_total" })).toBeNull();
    expect(validatePlan(["balance"])).toBeNull();
  });
});

const EN: [string, string, string?][] = [
  ["What is the total sales today?", "sales_total", "today"],
  ["how much did we sell yesterday", "sales_total", "yesterday"],
  ["sales this week", "sales_total", "this_week"],
  ["how much credit this month", "sales_total", "this_month"],
  ["payments collected this week", "payments_total", "this_week"],
  ["who owes the most", "owed_list"],
  ["who owes money", "owed_list"],
  ["Ramesh Sharma balance", "balance"],
  ["balance of Geeta", "balance"],
  ["history of Mohan Lal", "customer_history"],
  ["overdue customers", "overdue_list"],
  ["top customers by payments this month", "top_customers", "this_month"],
  ["item sales of atta today", "item_sales", "today"],
  ["show bill KH/2026-27/0001", "bill_lookup"],
  ["cash sales yesterday", "sales_total", "yesterday"],
  ["credit sales last week", "sales_total", "last_week"],
  ["payments last week", "payments_total", "last_week"],
  ["how much is owed in total", "owed_list"],
];
const HINGLISH: [string, string, string?][] = [
  ["is hafte kitna udhaar gaya", "sales_total", "this_week"],
  ["aaj kitni bikri hui", "sales_total", "today"],
  ["kal ki bikri kitni thi", "sales_total", "yesterday"],
  ["pichle hafte ka payment kitna aaya", "payments_total", "last_week"],
  ["is mahine ka udhaar kitna hai", "sales_total", "this_month"],
  ["sabka baaki kitna hai", "owed_list"],
  ["kiska kitna baaki hai", "owed_list"],
  ["Ramesh Sharma ka kitna baaki hai", "balance"],
  ["Geeta ka hisaab dikhao", "customer_history"],
  ["sabse zyada udhaar kisne liya", "owed_list"],
  ["overdue wale khate dikhao", "overdue_list"],
  ["atta ki bikri is hafte", "item_sales", "this_week"],
  ["bill KH/2026-27/0001 ka total", "bill_lookup"],
  ["pichle mahine ki sales kitni thi", "sales_total", "last_month"],
  ["is mahine sabse zyada kaun deta hai", "top_customers", "this_month"],
  ["kitne paise aaye aaj", "payments_total", "today"],
];
const HI: [string, string, string?][] = [
  ["आज कितनी बिक्री हुई", "sales_total", "today"],
  ["इस हफ्ते कितना उधार गया", "sales_total", "this_week"],
  ["कल की बिक्री कितनी थी", "sales_total", "yesterday"],
  ["पिछले हफ्ते कितना पैसा आया", "payments_total", "last_week"],
  ["सबसे ज़्यादा बाकी किसका है", "owed_list"],
  ["सबका बाकी कितना है", "owed_list"],
  ["गीता देवी का बाकी कितना है", "balance"],
  ["गीता का हिसाब दिखाओ", "customer_history"],
  ["पुराने उधार वाले खाते", "overdue_list"],
  ["इस महीने सबसे ज़्यादा पैसा किसने दिया", "top_customers", "this_month"],
  ["इस हफ्ते की वसूली", "payments_total", "this_week"],
  ["किसका कितना उधार बाकी है", "owed_list"],
  ["पिछले महीने की बिक्री", "sales_total", "last_month"],
  ["आज का कुल बिक्री", "sales_total", "today"],
  ["बिल KH/2026-27/0001 दिखाओ", "bill_lookup"],
];

describe("router phrasings map to the expected plan (K20 §3)", () => {
  for (const [name, table] of [["en", EN], ["hinglish", HINGLISH], ["hi", HI]] as const) {
    it(`${name}: at least 15 phrasings`, () => {
      expect(table.length).toBeGreaterThanOrEqual(15);
      for (const [q, expectedQ, range] of table) {
        const p = planFor(q);
        expect(p.q, q).toBe(expectedQ);
        if (range !== undefined) expect("range" in p && p.range, q).toBe(range);
      }
    });
  }
});

describe("writes are not asks (K20 Q2)", () => {
  const WRITES = [
    "Sharma ji ko 100 udhaar do",
    "Ramesh ne 200 diya",
    "Geeta ko 50 rupaye ka udhaar likho",
    "Mohan ko udhaar do",
    "Ramesh ka 500 payment le lo",
    "bill banao 300 ka",
    "Ramesh ne 300 liya",
    "atta 2 kilo likh do",
    "Geeta ka 40 jama karo",
    "Mohan 150 wapas kiya",
    "शर्मा जी को 100 उधार दो",
    "गीता को 200 दिया",
    "रमेश ने 50 रुपये दिए",
  ];
  it("at least 10 writes return not_a_query", () => {
    expect(WRITES.length).toBeGreaterThanOrEqual(10);
    for (const w of WRITES) expect(route(w, CUSTOMERS, ITEMS).kind, w).toBe("not_a_query");
  });
  it("a write never reaches the model", async () => {
    const client = fakeClient({ installedList: ["qwen3:4b-instruct"], reply: () => '{"q":"owed_list"}' });
    const r = await ask("Ramesh ne 200 diya", { ...fixtureInput(), client });
    expect(r.kind).toBe("not_a_query");
    expect(client.calls.filter((c) => c.kind === "chat")).toHaveLength(0);
  });
});

describe("clarify rules (K20 §4, L4)", () => {
  it("a sales question with no period asks which day, and gives no number", async () => {
    const r = await ask("bikri kitni hui", fixtureInput());
    expect(r).toMatchObject({ kind: "clarify", reason: "range" });
  });
  it("two customers named Sharma ask which one, and give no value", async () => {
    const r = await ask("sharma ji ka baaki kitna hai", fixtureInput());
    expect(r.kind).toBe("clarify");
    if (r.kind === "clarify") {
      expect(r.reason).toBe("which_customer");
      expect(r.text).toMatch(/Ramesh Sharma/);
      expect(r.text).toMatch(/Suresh Sharma/);
    }
  });
  it("an unknown customer name says no khata, with no number", async () => {
    const r = await ask("Mohan Singh ka baaki", fixtureInput());
    expect(r).toMatchObject({ kind: "clarify", reason: "no_khata" });
  });
  it("an unknown item is asked about, never fuzzy-matched", async () => {
    const r = await ask("paneer ki bikri aaj", fixtureInput());
    expect(r).toMatchObject({ kind: "clarify", reason: "no_match" });
  });
});

describe("executor: exact figures from a fixed ledger (K20 §2, §5)", () => {
  const run = (q: string) => {
    const r = route(q, CUSTOMERS, ITEMS);
    if (r.kind !== "plan") throw new Error(`no plan for ${q}`);
    return execute(r.plan, { state: fixtureLedger(), customers: CUSTOMERS, items: ITEMS, now: NOW, lang: "hinglish" });
  };
  it("balance of a named customer", () => {
    expect((run("Ramesh Sharma ka kitna baaki hai") as { answer: Answer }).answer.valuePaise).toBe(30_000);
    expect((run("Geeta ka baaki") as { answer: Answer }).answer.valuePaise).toBe(6_000);
    expect((run("Suresh Sharma ka baaki") as { answer: Answer }).answer.valuePaise).toBe(0);
  });
  it("owed list totals every positive balance, largest first", () => {
    const a = (run("sabka baaki kitna hai") as { answer: Answer }).answer;
    expect(a.valuePaise).toBe(66_000);
    expect(a.rows.map((r) => r.label)).toEqual(["Mohan Lal", "Ramesh Sharma", "Geeta"]);
  });
  it("sales and payments by period, with cash sales and payments kept apart", () => {
    expect((run("aaj kitni bikri hui") as { answer: Answer }).answer.valuePaise).toBe(15_000);
    expect((run("is hafte ki bikri") as { answer: Answer }).answer.valuePaise).toBe(69_500);
    expect((run("is hafte kitna udhaar gaya") as { answer: Answer }).answer.valuePaise).toBe(50_000);
    expect((run("kal ki bikri kitni thi") as { answer: Answer }).answer.valuePaise).toBe(54_500);
    expect((run("pichle hafte ka payment kitna aaya") as { answer: Answer }).answer.valuePaise).toBe(4_000);
    expect((run("is hafte ki vasooli") as { answer: Answer }).answer.valuePaise).toBe(20_000);
    expect((run("is mahine ki bikri") as { answer: Answer }).answer.valuePaise).toBe(109_500);
  });
  it("top customers and a customer's history", () => {
    const top = (run("is mahine sabse zyada bikri kisne ki") as { answer: Answer }).answer;
    expect(top.valuePaise).toBe(90_000);
    expect(top.rows[0]).toMatchObject({ label: "Ramesh Sharma", paise: 50_000 });
    const pay = (run("is mahine sabse zyada kaun deta hai") as { answer: Answer }).answer;
    expect(pay.valuePaise).toBe(24_000);
    expect(pay.rows[0]).toMatchObject({ label: "Ramesh Sharma", paise: 20_000 });
    expect((run("Ramesh Sharma ka hisaab") as { answer: Answer }).answer.valuePaise).toBe(30_000);
  });
  it("item sales from bill lines, and bill lookup by number", () => {
    expect((run("kal atta ki bikri kitni thi") as { answer: Answer }).answer.valuePaise).toBe(4_500);
    const b = (run("bill KH/2026-27/0001 ka total") as { answer: Answer }).answer;
    expect(b.valuePaise).toBe(4_500);
    expect(b.evidence).toEqual([{ billId: "b1" }]);
  });
  it("overdue list uses K19's rule (days since last payment)", async () => {
    const later = await ask("overdue wale khate", { ...fixtureInput(), now: "2027-01-20T10:00:00+05:30" });
    expect(answerOf(later).valuePaise).toBe(66_000);
    const now = await ask("overdue wale khate", fixtureInput());
    expect(answerOf(now).valuePaise).toBe(0);
  });
  it("payments this month include the 9 Dec payment; an unknown bill is value 0", () => {
    expect((run("is mahine ka payment") as { answer: Answer }).answer.valuePaise).toBe(24_000);
    const none = execute({ q: "bill_lookup", number: "XX/0000" }, { state: fixtureLedger(), customers: CUSTOMERS, items: ITEMS, now: NOW, lang: "en" });
    expect(none).toMatchObject({ kind: "answer", answer: { valuePaise: 0, text: T.en.bill_missing } });
  });
});

describe("reversals reduce totals; cash sales never change a balance (K03 §2)", () => {
  it("reversing a credit sale lowers the balance, the owed total and the sales for the day written", async () => {
    const base = fixtureLedger();
    const reversed = reverseEntry(base, { reversalId: "r1", entryId: "e1", createdAt: "2026-12-16T11:00:00+05:30", confirmedByUser: true });
    expect(balance(reversed, "c-ramesh")).toBe(-20_000);
    const owed = await ask("sabka baaki kitna hai", { ...fixtureInput(reversed) });
    expect(answerOf(owed).valuePaise).toBe(36_000);
    const week = await ask("is hafte kitna udhaar gaya", fixtureInput(reversed));
    expect(answerOf(week).valuePaise).toBe(0);
    const yesterday = await ask("kal ki bikri kitni thi", fixtureInput(reversed));
    expect(answerOf(yesterday).valuePaise).toBe(54_500);
  });
  it("a cash sale never changes a balance", () => {
    const base = fixtureLedger();
    const withCash = appendEntry(base, {
      id: "e8", shopId: "shop1", customerId: "c-mohan", kind: "cash_sale", amountPaise: 9_000, reversesEntryId: null,
      confirmedByUser: true, billId: null, createdAt: "2026-12-16T10:30:00+05:30", source: "text", note: null,
    });
    expect(balance(withCash, "c-mohan")).toBe(balance(base, "c-mohan"));
  });
});

describe("reconciliation: evidence adds up to the value (K20 §5)", () => {
  const plans = [
    "sabka baaki kitna hai",
    "aaj kitni bikri hui",
    "is mahine ki bikri",
    "is hafte ki vasooli",
    "Ramesh Sharma ka hisaab",
    "Ramesh Sharma ka kitna baaki hai",
  ];
  for (const q of plans) {
    it(`"${q}"`, () => {
      const state = fixtureLedger();
      const a = answerOf(execute(planFor(q), { state, customers: CUSTOMERS, items: ITEMS, now: NOW, lang: "en" }));
      const signed = a.plan.q === "payments_total" ? -1 : 1;
      expect(signed * evidenceSum(state, a)).toBe(a.valuePaise);
    });
  }
  it("payments are negative in storage; the figure is their negated sum", () => {
    const state = fixtureLedger();
    const a = answerOf(execute({ q: "payments_total", range: "this_week" }, { state, customers: CUSTOMERS, items: ITEMS, now: NOW, lang: "en" }));
    expect(a.valuePaise).toBe(20_000);
    expect(-evidenceSum(state, a)).toBe(20_000);
  });
});

/** Deterministic pseudo-random numbers (no Math.random), so the property test is repeatable. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("property: agrees with K03 balance and K19 outstanding (K20 §7)", () => {
  for (let seed = 1; seed <= 25; seed++) {
    it(`random ledger ${seed}`, () => {
      const rand = rng(seed);
      let state = emptyLedger();
      let n = 0;
      for (let i = 0; i < 40; i++) {
        const c = CUSTOMERS[Math.floor(rand() * 3)];
        const day = `2026-12-${String(1 + Math.floor(rand() * 16)).padStart(2, "0")}`;
        const amount = 100 * (1 + Math.floor(rand() * 500));
        const isPayment = rand() < 0.35;
        try {
          state = appendEntry(state, {
            id: `p${seed}-${n++}`, shopId: "shop1", customerId: c.id,
            kind: isPayment ? "payment" : "credit_sale", amountPaise: isPayment ? -amount : amount,
            reversesEntryId: null, confirmedByUser: true, billId: null,
            createdAt: `${day}T10:00:00+05:30`, source: "text", note: null,
          });
        } catch {
          // An entry the ledger refuses is skipped; the property is about the ledger that exists.
        }
      }
      const a = answerOf(execute({ q: "owed_list" }, { state, customers: CUSTOMERS, items: ITEMS, now: NOW, lang: "en" }));
      const brief = buildBriefing(state, CUSTOMERS, ITEMS, NOW, "Asia/Kolkata");
      expect(a.valuePaise).toBe(brief.totalOutstandingPaise);
      for (const c of CUSTOMERS) {
        const bal = balance(state, c.id);
        const row = a.rows.find((r) => r.customerId === c.id);
        expect(row?.paise ?? 0).toBe(Math.max(bal, 0));
      }
      expect(evidenceSum(state, a)).toBe(a.valuePaise);
    });
  }
});

describe("read-only by construction (K20 Q1)", () => {
  it("the ledger is deep-equal before and after every kind of question", async () => {
    const state = fixtureLedger();
    const before = structuredClone(state);
    const questions = [...EN, ...HINGLISH, ...HI].map(([q]) => q);
    questions.push("Ramesh ne 200 diya", "sharma ji ka baaki", "paneer ki bikri aaj", "dukaan ka haal kaisa hai");
    for (const q of questions) await ask(q, { ...fixtureInput(state) });
    expect(state).toEqual(before);
  });
  it("the ask modules import no write function", () => {
    const dir = __dirname;
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "testkit.ts");
    for (const f of files) {
      const src = fs.readFileSync(path.join(dir, f), "utf8");
      expect(src, f).not.toMatch(/\b(appendEntry|issueBill|reverseEntry|cancelBill)\b/);
      expect(src, f).not.toMatch(/\bDate\.now\s*\(/);
      expect(src, f).not.toMatch(/\bfetch\s*\(/);
      expect(src, f).not.toMatch(/\bconsole\.\w+\s*\(/);
    }
  });
});

describe("model guard (fake transport only, K20 §3)", () => {
  const base = (client: ReturnType<typeof fakeClient> | null) => ({ ...fixtureInput(), client });
  const DUKAAN = "dukaan ka haal kaisa hai"; // matches no keyword, so the model is asked

  it("a valid plan from the model is run through the executor", async () => {
    const client = fakeClient({ installedList: ["qwen3:4b-instruct"], reply: () => '{"q":"owed_list"}' });
    const r = await ask(DUKAAN, base(client));
    expect(answerOf(r).valuePaise).toBe(66_000);
  });
  it("sends only the question text to the model, never the ledger", async () => {
    let seen = "";
    const client = fakeClient({ installedList: ["qwen3:4b-instruct"], reply: (req) => { seen = req.user; return '{"q":"owed_list"}'; } });
    await ask(DUKAAN, base(client));
    expect(seen).toBe(DUKAAN);
  });
  const cases: [string, string][] = [
    ["an extra field", '{"q":"owed_list","amountPaise":66000}'],
    ["an amount in a name", '{"q":"balance","customer":"Ramesh 300"}'],
    ["an unknown query", '{"q":"drop_table"}'],
    ["not JSON", "here is your answer: 66000"],
  ];
  for (const [label, reply] of cases) {
    it(`${label} ends as unsupported`, async () => {
      const client = fakeClient({ installedList: ["qwen3:4b-instruct"], reply: () => reply });
      const r = await ask(DUKAAN, base(client));
      expect(r.kind).toBe("unsupported");
    });
  }
  it("a timeout ends as unsupported", async () => {
    const client = fakeClient({ installedList: ["qwen3:4b-instruct"], reply: () => { throw new ModelUnavailable("timeout (fake)"); } });
    expect((await ask(DUKAAN, base(client))).kind).toBe("unsupported");
  });
  it("a model that is down ends as unsupported", async () => {
    const client = fakeClient({ down: true });
    expect((await ask(DUKAAN, base(client))).kind).toBe("unsupported");
  });
  it("no model says basic mode in the same line", async () => {
    const r = await ask(DUKAAN, base(null));
    expect(r.kind).toBe("unsupported");
    if (r.kind === "unsupported") expect(r.text).toContain(T.hinglish.basic_mode);
  });
  it("a non-localhost model host is refused at construction", () => {
    expect(() => ollamaClient({ baseUrl: "http://example.com:11434" })).toThrow();
  });
});

describe("reply text (K20 §5, CLAUDE.md rule 9)", () => {
  it("never uses a status word the data cannot prove", () => {
    for (const lang of ["en", "hinglish", "hi"] as const) {
      for (const v of Object.values(T[lang])) expect(v).not.toMatch(/submitted|filed|approved|guaranteed/i);
    }
  });
  it("a balance answer names the customer", async () => {
    const a = answerOf(await ask("Ramesh Sharma ka baaki kitna hai", fixtureInput()));
    expect(a.text).toContain("Ramesh Sharma");
  });
});
