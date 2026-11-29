// Intent layer: varied phrasings give the same action, the gate refuses what it must, and the AI path is off without a key.
// No network, no real provider: the AI tests use a fake transport only.
import { afterEach, describe, expect, it, vi } from "vitest";
import { runBarCommand } from "../ui/agentBar";
import { newSession } from "../engine/engine";
import type { Ctx } from "../engine/types";
import { parseVoiceControl } from "../ai/voiceNav";
import { gate } from "./gate";
import { interpret, parserProposal, type AiInterpreter } from "./interpret";
import { aiInterpreterFromEnv, AI_KEY_ENV, type AiTransport } from "./ai";
import { matchNavigation, matchQuery } from "./synonyms";
import type { Proposal } from "./types";

const CUSTOMERS = [{ id: "c1", name: "Ramesh Sharma" }];
const NOW = "2026-11-29T10:00:00+05:30";
const CTX: Ctx = { now: NOW, nowMs: Date.parse(NOW), newId: () => "id-1" };

afterEach(() => {
  vi.restoreAllMocks();
});

// ---------- same action, different words ----------

const KHATA = [
  "khata kholo", "khata dikhao", "khata khol do", "open khata", "show khata", "khate kholo",
  "mujhe khata dikhaiye", "ledger dikhao", "open ledger", "grahak list dikhao", "udhaar khata kholo",
  "khata screen dikhao", "please khata dikhao", "khata dikhaiye", "khaata kholo", "customers dikhao",
];
const BILLS = [
  "bills dikhao", "bill list dikhao", "bill history kholo", "open bills", "mujhe bills dikhao",
  "invoices dikhao", "parchi dikhao", "show invoices",
];
const TODAY = ["aaj ka hisaab kholo", "today screen dikhao", "daily summary dikhao", "open today", "aaj dikhao"];

describe("navigation: different phrasings, same screen", () => {
  it.each(KHATA)("'%s' opens khata", (text) => {
    expect(parserProposal(text, CUSTOMERS)?.voice).toEqual({ type: "navigate", view: "khata" });
  });
  it.each(BILLS)("'%s' opens bills", (text) => {
    expect(parserProposal(text, CUSTOMERS)?.voice).toEqual({ type: "navigate", view: "bills" });
  });
  it.each(TODAY)("'%s' opens today", (text) => {
    expect(parserProposal(text, CUSTOMERS)?.voice).toEqual({ type: "navigate", view: "today" });
  });
});

// ---------- queries ----------

const DAILY = ["aaj ka hisaab batao", "aaj kitna bika", "aaj ki bikri kitni hai", "aaj ka total", "today's total",
  "daily total batao", "kitna bika aaj", "aaj kitna kamaya"];
const OWED = ["kiska kitna baaki hai", "sabka baaki batao", "baaki list dikhao", "udhaar list dikhao",
  "kitna baaki hai sab ka", "who owes", "owed list dikhao", "kiska baaki batao"];

describe("queries: different phrasings, same action", () => {
  it.each(DAILY)("'%s' is today's total", (text) => {
    expect(matchQuery(text)).toBe("query_daily_total");
    expect(parserProposal(text, CUSTOMERS)?.command).toEqual({ intent: "query_daily_total" });
  });
  it.each(OWED)("'%s' is the owed list", (text) => {
    expect(matchQuery(text)).toBe("query_owed_list");
    expect(parserProposal(text, CUSTOMERS)?.command).toEqual({ intent: "query_owed_list" });
  });
});

describe("the synonym layer never guesses", () => {
  it("a named customer's balance is not claimed by a synonym", () => {
    expect(matchQuery("Ramesh ka baaki kitna hai")).toBeNull();
  });
  it("an amount is never swallowed by a screen or query synonym", () => {
    expect(matchNavigation("khata 500 rupaye")).toBeNull();
    expect(matchQuery("aaj ka hisaab 500")).toBeNull();
  });
  it("two screens in one utterance are not guessed", () => {
    expect(matchNavigation("khata aur bills dikhao")).toBeNull();
  });
  it("a sale is not turned into navigation", () => {
    expect(parserProposal("chawal 2 kilo Ramesh ko 120 rupaye udhaar", CUSTOMERS)).toBeNull();
  });
});

// ---------- the gate ----------

const nav = (over: Partial<Proposal> = {}) => ({ action: "navigate", view: "khata", confidence: 1, source: "parser", ...over });

describe("gate: refuses what it must", () => {
  it("refuses an action that is not on the list", () => {
    expect(gate({ action: "delete_all_entries", confidence: 1, source: "ai" }, { mode: "propose" })).toEqual({ ok: false, reason: "unknown_action" });
  });
  it("refuses navigation to a screen that does not exist", () => {
    expect(gate(nav({ view: "reports" as never }), { mode: "propose" })).toEqual({ ok: false, reason: "unknown_screen" });
  });
  it("refuses a money write without read-back confirmation", () => {
    const sale = { action: "sale", confidence: 1, source: "parser", command: { intent: "sale" } };
    expect(gate(sale, { mode: "write" })).toEqual({ ok: false, reason: "money_write_needs_readback" });
    expect(gate(sale, { mode: "write", readBackConfirmed: true }).ok).toBe(true);
  });
  it("refuses a proposal that claims the user already confirmed", () => {
    const sale = { action: "sale", confidence: 1, source: "parser", command: { intent: "sale" }, confirmedByUser: true };
    expect(gate(sale, { mode: "propose" })).toEqual({ ok: false, reason: "claims_confirmation" });
  });
  it("refuses a low-confidence action", () => {
    expect(gate(nav({ confidence: 0.79 }), { mode: "propose" })).toEqual({ ok: false, reason: "low_confidence" });
    expect(gate(nav({ confidence: 0.8 }), { mode: "propose" }).ok).toBe(true);
  });
  it("refuses a missing screen", () => {
    expect(gate({ action: "navigate", confidence: 1, source: "parser" }, { mode: "propose" })).toEqual({ ok: false, reason: "missing_field" });
  });
  it("refuses non-objects", () => {
    expect(gate("navigate", { mode: "propose" })).toEqual({ ok: false, reason: "bad_shape" });
  });
});

// ---------- the AI path ----------

describe("AI interpreter: off by default", () => {
  it("no key in the environment means no interpreter, and the transport is never built", () => {
    const makeTransport = vi.fn();
    expect(aiInterpreterFromEnv({}, makeTransport)).toBeNull();
    expect(aiInterpreterFromEnv({ [AI_KEY_ENV]: "   " }, makeTransport)).toBeNull();
    expect(makeTransport).not.toHaveBeenCalled();
  });
  it("a key without a supplied transport still means no interpreter (no provider chosen in this build)", () => {
    expect(aiInterpreterFromEnv({ [AI_KEY_ENV]: "test-only-value" })).toBeNull();
  });
  it("with a key and a transport, the transport is used; the key goes only to the factory", () => {
    const complete = vi.fn(async () => JSON.stringify({ action: "navigate", view: "setup", confidence: 0.9 }));
    const makeTransport = vi.fn((_key: string): AiTransport => ({ complete }));
    const ai = aiInterpreterFromEnv({ [AI_KEY_ENV]: "test-only-value" }, makeTransport);
    expect(ai).not.toBeNull();
    expect(makeTransport).toHaveBeenCalledWith("test-only-value");
  });
});

describe("AI path through the same gate", () => {
  const UNKNOWN_TO_PARSER = "dukaan ka haal batao";

  it("is never consulted when the deterministic path understands the utterance", async () => {
    const spy: AiInterpreter = { propose: vi.fn(async () => ({ action: "sale", confidence: 1 })) };
    const p = await interpret("khata kholo", CUSTOMERS, spy);
    expect(p?.view).toBe("khata");
    expect(spy.propose).not.toHaveBeenCalled();
  });

  it("is not consulted at all when there is no interpreter (no key)", async () => {
    const spy = vi.fn(async () => ({}));
    expect(await interpret(UNKNOWN_TO_PARSER, CUSTOMERS, null)).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it("a fake AI proposing an unlisted action is refused", async () => {
    const fake: AiInterpreter = { propose: async () => ({ action: "transfer_money", confidence: 1 }) };
    expect(await interpret(UNKNOWN_TO_PARSER, CUSTOMERS, fake)).toBeNull();
  });

  it("a fake AI navigating to a missing screen is refused", async () => {
    const fake: AiInterpreter = { propose: async () => ({ action: "navigate", view: "reports", confidence: 0.95 }) };
    expect(await interpret(UNKNOWN_TO_PARSER, CUSTOMERS, fake)).toBeNull();
  });

  it("a fake AI low-confidence answer is refused", async () => {
    const fake: AiInterpreter = { propose: async () => ({ action: "navigate", view: "setup", confidence: 0.3 }) };
    expect(await interpret(UNKNOWN_TO_PARSER, CUSTOMERS, fake)).toBeNull();
  });

  it("a fake AI money action on an utterance that is not that action is refused", async () => {
    const fake: AiInterpreter = { propose: async () => ({ action: "sale", confidence: 0.99, confirmedByUser: true, amountPaise: 99900 }) };
    expect(await interpret(UNKNOWN_TO_PARSER, CUSTOMERS, fake)).toBeNull();
  });

  it("a fake AI navigation that is valid is accepted, and extra fields are dropped", async () => {
    const fake: AiInterpreter = { propose: async () => ({ action: "navigate", view: "setup", confidence: 0.9, voice: { type: "set_theme", theme: "dark" } }) };
    const p = await interpret(UNKNOWN_TO_PARSER, CUSTOMERS, fake);
    expect(p).toMatchObject({ action: "navigate", view: "setup", source: "ai" });
    expect(p?.voice).toBeUndefined();
  });
});

// ---------- privacy and wiring ----------

describe("nothing personal is logged", () => {
  it("interpreting a sale, a name and an amount writes no console output", () => {
    const spies = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error"), vi.spyOn(console, "info")];
    parserProposal("Ramesh ko 500 rupaye udhaar likh do", CUSTOMERS);
    parserProposal("khata kholo", CUSTOMERS);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });
});

describe("agent bar uses the intent layer", () => {
  const session = () => newSession({ id: "s1", prefix: "KH" }, [], [], "hinglish");

  it("'grahak list dikhao' is a navigation result that the bar reports", () => {
    const r = runBarCommand({ session: session(), view: "home" }, "grahak list dikhao", CTX);
    expect(r.kind).toBe("nav");
    expect(r.nav).toEqual({ type: "navigate", view: "khata" });
    expect(r.navigates).toBe(true);
  });

  it("'aaj ka hisaab batao' goes to the engine as today's total and writes nothing", () => {
    const r = runBarCommand({ session: session(), view: "home" }, "aaj ka hisaab batao", CTX);
    expect(r.kind).toBe("turn");
    expect(r.intent).toBe("query_daily_total");
    expect(r.session.ledger.entries).toHaveLength(0);
  });

  it("existing app-control words still come from the parser path", () => {
    expect(parseVoiceControl("dark mode on karo", CUSTOMERS)).toEqual({ type: "set_theme", theme: "dark" });
    const r = runBarCommand({ session: session(), view: "home" }, "dark mode on karo", CTX);
    expect(r.nav).toEqual({ type: "set_theme", theme: "dark" });
  });
});
