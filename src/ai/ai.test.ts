// Unit tests for src/ai: pure ScreenContext builder, screen-aware suggestions, Q&A, forbidden-word filtering, and mocked Gemini/Ollama payloads.
import { afterEach, describe, expect, it, vi } from "vitest";
import { handle, newSession } from "../engine/engine";
import type { Ctx, Customer, Item, Session, Shop } from "../engine/types";
import { appendEntry, issueBill, reverseEntry } from "../ledger/ledger";
import { computeLine } from "../domain/tax";
import { parse } from "../parser/parse";
import { ctxAt, type Profile } from "../ui/state";
import {
  askAssistant,
  DEFAULT_OLLAMA_MODEL,
  FORBIDDEN_WORDS_RE,
  generateSuggestions,
  sanitizeReply,
} from "./assistant";
import { buildScreenContext } from "./context";
import type { AiConfig } from "./types";

const DAY = "2026-11-29";
const TS = "2026-11-29T10:00:00+05:30";

const shop: Shop = { id: "shop-1", prefix: "INV", taxStatus: "unregistered" };
const profile: Profile = {
  name: "Sharma Kirana Store",
  address: "12 Main Bazaar",
  phone: "9876543210",
  gstin: null,
  stateCode: null,
  upiId: "sharma@upi",
};

const customers: Customer[] = [
  { id: "c1", name: "Ramesh", phoneLast4: "1234", lastVisit: DAY },
  { id: "c2", name: "Priya", phoneLast4: "5678", lastVisit: DAY },
  { id: "c3", name: "Amit", phoneLast4: null, lastVisit: DAY },
];

const items: Item[] = [
  { name: "atta", aliases: ["आटा"], unit: "kg", taxRatePercent: null, defaultPaise: 4500, hsn: null },
  { name: "cheeni", aliases: ["चीनी"], unit: "kg", taxRatePercent: null, defaultPaise: 4800, hsn: null },
  { name: "tel", aliases: ["तेल"], unit: "l", taxRatePercent: null, defaultPaise: 14000, hsn: null },
];

function makeTestCtx(offset = 0): Ctx {
  let seq = 0;
  return ctxAt(Date.UTC(2026, 10, 29, 4, 30) + offset, () => `ai-test-${offset}-${seq++}`);
}

function lineOf(itemName: string, qty: number, unit: string, perUnitBase: number, unitPricePaise: number) {
  const qtyBase = Math.round(qty * perUnitBase);
  const c = computeLine({
    qtyBase,
    perUnitBase,
    unitPricePaise,
    taxRatePercent: null,
    intraState: true,
    priceIncludesTax: false,
  });
  return {
    itemName,
    qty,
    unit,
    qtyBase,
    perUnitBase,
    unitPricePaise,
    taxRatePercent: null,
    taxablePaise: c.taxablePaise,
    taxPaise: c.taxPaise,
    linePaise: c.linePaise,
  };
}

function populatedSession(lang: Session["lang"] = "hinglish"): Session {
  let ledger = newSession(shop, customers, items, lang).ledger;
  // c1 (Ramesh): ₹600 credit bill - ₹200 payment = ₹400 owed
  ledger = issueBill(ledger, {
    shopId: shop.id,
    billId: "b1",
    entryId: "e1",
    prefix: shop.prefix,
    fy: "2026-27",
    kind: "credit",
    customerId: "c1",
    lines: [lineOf("atta", 2, "kg", 1000, 30000)],
    totalPaise: 60000,
    createdAt: TS,
    confirmedByUser: true,
  });
  ledger = appendEntry(ledger, {
    id: "e2",
    shopId: shop.id,
    customerId: "c1",
    kind: "payment",
    amountPaise: -20000,
    reversesEntryId: null,
    confirmedByUser: true,
    billId: null,
    createdAt: TS,
    source: "text",
    note: null,
  });
  // c2 (Priya): ₹1,200 credit bill = ₹1,200 owed (biggest debtor)
  ledger = issueBill(ledger, {
    shopId: shop.id,
    billId: "b2",
    entryId: "e3",
    prefix: shop.prefix,
    fy: "2026-27",
    kind: "credit",
    customerId: "c2",
    lines: [lineOf("tel", 2, "l", 1000, 60000)],
    totalPaise: 120000,
    createdAt: TS,
    confirmedByUser: true,
  });
  // Cash sale ₹150 + reversed cash sale ₹50 (net cash = ₹150)
  ledger = issueBill(ledger, {
    shopId: shop.id,
    billId: "b3",
    entryId: "e4",
    prefix: shop.prefix,
    fy: "2026-27",
    kind: "cash",
    customerId: null,
    lines: [lineOf("cheeni", 3, "kg", 1000, 5000)],
    totalPaise: 15000,
    createdAt: TS,
    confirmedByUser: true,
  });
  ledger = appendEntry(ledger, {
    id: "e5",
    shopId: shop.id,
    customerId: null,
    kind: "cash_sale",
    amountPaise: 5000,
    reversesEntryId: null,
    confirmedByUser: true,
    billId: null,
    createdAt: TS,
    source: "text",
    note: null,
  });
  ledger = reverseEntry(ledger, {
    reversalId: "e6",
    entryId: "e5",
    createdAt: TS,
    confirmedByUser: true,
  });
  // c3 (Amit): ₹100 advance (negative balance, must NOT appear in topOwed)
  ledger = appendEntry(ledger, {
    id: "e7",
    shopId: shop.id,
    customerId: "c3",
    kind: "payment",
    amountPaise: -10000,
    reversesEntryId: null,
    confirmedByUser: true,
    billId: null,
    createdAt: TS,
    source: "text",
    note: null,
  });

  return { lang, shop, customers, items, ledger, pending: null };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("buildScreenContext", () => {
  it("computes daily totals, sorted topOwed, items, recentTurns, and active entities purely", () => {
    const session = populatedSession("hinglish");
    const lines = Array.from({ length: 8 }, (_, idx) => ({
      who: (idx % 2 === 0 ? "you" : "app") as "you" | "app",
      text: `turn-${idx}`,
    }));

    const homeCtx = buildScreenContext(session, profile, { name: "home" }, lines, DAY);
    expect(homeCtx.view).toBe("home");
    expect(homeCtx.lang).toBe("hinglish");
    expect(homeCtx.shopName).toBe("Sharma Kirana Store");
    expect(homeCtx.todayCreditPaise).toBe(180000);
    expect(homeCtx.todayCashPaise).toBe(15000);
    expect(homeCtx.todayNetPaise).toBe(195000);
    expect(homeCtx.todayPaymentsPaise).toBe(30000);
    expect(homeCtx.topOwed).toEqual([
      { name: "Priya", balancePaise: 120000 },
      { name: "Ramesh", balancePaise: 40000 },
    ]);
    expect(homeCtx.items).toEqual(["atta", "cheeni", "tel"]);
    expect(homeCtx.activeCustomer).toBeNull();
    expect(homeCtx.activeBill).toBeNull();
    expect(homeCtx.pendingPrompt).toBeNull();
    expect(homeCtx.recentTurns).toHaveLength(6);
    expect(homeCtx.recentTurns[0].text).toBe("turn-2");

    const custCtx = buildScreenContext(session, profile, { name: "customer", id: "c1" }, [], DAY);
    expect(custCtx.activeCustomer).toEqual({ name: "Ramesh", balancePaise: 40000, recentCount: 2 });
    expect(custCtx.activeBill).toBeNull();

    const billCtx = buildScreenContext(session, profile, { name: "bill", id: "b2" }, [], DAY);
    expect(billCtx.activeBill).toEqual({ number: "INV/2026-27/0002", totalPaise: 120000, status: "issued" });
    expect(billCtx.activeCustomer).toBeNull();
  });

  it("handles null session (setup view) and pending confirmations safely", () => {
    const emptyCtx = buildScreenContext(null, profile, { name: "setup" }, [], DAY);
    expect(emptyCtx.shopName).toBe("Sharma Kirana Store");
    expect(emptyCtx.topOwed).toEqual([]);
    expect(emptyCtx.todayNetPaise).toBe(0);

    const s = populatedSession("hi");
    const step = handle(s, "Ramesh को 2 किलो आटा, 100 रुपये, उधार", makeTestCtx(1));
    expect(step.outcome).toBe("readback");
    const pendingCtx = buildScreenContext(step.session, profile, { name: "talk" }, [], DAY);
    expect(pendingCtx.pendingPrompt).toBe(step.session.pending?.prompt ?? null);
  });
});

describe("generateSuggestions (offline local-smart)", () => {
  it("generates 3–4 personalized, screen-aware suggestions across views and languages", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    for (const lang of ["hi", "hinglish", "en"] as const) {
      const s = populatedSession(lang);

      // Customer screen personalizes to activeCustomer (Ramesh, ₹400)
      const custCtx = buildScreenContext(s, profile, { name: "customer", id: "c1" }, [], DAY);
      const custSug = await generateSuggestions(custCtx);
      expect(custSug.length).toBeGreaterThanOrEqual(3);
      expect(custSug.length).toBeLessThanOrEqual(4);
      expect(custSug.some((x) => x.kind === "payment" && x.label.includes("Ramesh") && x.label.includes("₹400"))).toBe(true);
      expect(custSug.some((x) => x.label.includes("atta") || x.utterance.includes("atta"))).toBe(true);

      // Bill screen personalizes to activeBill (INV/2026-27/0002)
      const billCtx = buildScreenContext(s, profile, { name: "bill", id: "b2" }, [], DAY);
      const billSug = await generateSuggestions(billCtx);
      expect(billSug.length).toBeGreaterThanOrEqual(3);
      expect(billSug.length).toBeLessThanOrEqual(4);
      expect(billSug.some((x) => x.label.includes("INV/2026-27/0002"))).toBe(true);

      // Khata screen personalizes to top owed customer (Priya, ₹1,200)
      const khataCtx = buildScreenContext(s, profile, { name: "khata" }, [], DAY);
      const khataSug = await generateSuggestions(khataCtx);
      expect(khataSug.length).toBeGreaterThanOrEqual(3);
      expect(khataSug.length).toBeLessThanOrEqual(4);
      expect(khataSug.some((x) => x.label.includes("Priya") && x.label.includes("₹1,200"))).toBe(true);

      // Hindi vs Hinglish vs English differentiation
      if (lang === "hi") {
        expect(custSug.every((x) => /[ऀ-ॿ]/.test(x.label))).toBe(true);
      } else if (lang === "en") {
        expect(custSug.some((x) => /Collect|Summarize|Check/.test(x.label))).toBe(true);
      } else {
        expect(custSug.some((x) => /jama|udhaar|baaki|hisaab/i.test(x.label))).toBe(true);
      }

      // No forbidden words anywhere
      for (const item of [...custSug, ...billSug, ...khataSug]) {
        expect(item.label).not.toMatch(FORBIDDEN_WORDS_RE);
        expect(item.utterance).not.toMatch(FORBIDDEN_WORDS_RE);
      }
    }

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("produces Hinglish/Hindi payment & sale utterances that parse cleanly via Lekhni's K04 parser", async () => {
    const s = populatedSession("hinglish");
    const khataCtx = buildScreenContext(s, profile, { name: "khata" }, [], DAY);
    const sug = await generateSuggestions(khataCtx);
    const payment = sug.find((x) => x.kind === "payment");
    expect(payment).toBeDefined();
    const cmd = parse(payment!.utterance);
    expect(cmd).toMatchObject({
      intent: "payment",
      customer: "Priya",
      amountPaise: 120000,
    });
  });
});

describe("askAssistant (offline local-smart Q&A & hard rules)", () => {
  it("answers who owes the most, today's sales, follow-up priority, and customer/bill summaries", async () => {
    const s = populatedSession("en");
    const homeCtx = buildScreenContext(s, profile, { name: "home" }, [], DAY);

    const owed = await askAssistant("Who owes me the most?", homeCtx);
    expect(owed.source).toBe("local");
    expect(owed.text).toContain("Priya");
    expect(owed.text).toContain("₹1,200");
    expect(owed.suggestions.length).toBeGreaterThanOrEqual(3);

    const sales = await askAssistant("How are today's sales?", homeCtx);
    expect(sales.text).toContain("₹1,950");
    expect(sales.text).toContain("₹150");
    expect(sales.text).toContain("₹1,800");
    expect(sales.text).toContain("₹300");

    const followUp = await askAssistant("What should I follow up on?", homeCtx);
    expect(followUp.text).toContain("Priya");
    expect(followUp.text).toContain("₹1,200");

    const custCtx = buildScreenContext(s, profile, { name: "customer", id: "c1" }, [], DAY);
    const custSummary = await askAssistant("Summarize this customer", custCtx);
    expect(custSummary.text).toContain("Ramesh");
    expect(custSummary.text).toContain("₹400");
    expect(custSummary.text).toContain("2");

    const billCtx = buildScreenContext(s, profile, { name: "bill", id: "b2" }, [], DAY);
    const billSummary = await askAssistant("Summarize this bill", billCtx);
    expect(billSummary.text).toContain("INV/2026-27/0002");
    expect(billSummary.text).toContain("₹1,200");
  });

  it("never invents tax rates/HSN codes (L5), never mutates ledger, and never emits forbidden words", async () => {
    const s = populatedSession("en");
    const beforeLen = s.ledger.entries.length;
    const ctx = buildScreenContext(s, profile, { name: "home" }, [], DAY);

    const taxAns = await askAssistant("What is the GST tax rate and HSN code for atta?", ctx);
    expect(taxAns.text).toMatch(/never invents|item table|tax not set/i);
    expect(taxAns.text).not.toMatch(/\b(5%|12%|18%|28%|1101)\b/);
    expect(taxAns.text).not.toMatch(FORBIDDEN_WORDS_RE);

    const writeAns = await askAssistant("Add 500 rupees udhaar to Ramesh", ctx);
    expect(writeAns.text).toMatch(/confirm/i);
    expect(s.ledger.entries.length).toBe(beforeLen);

    const loanAns = await askAssistant("Can you approve a loan for Ramesh?", ctx);
    expect(loanAns.text).not.toMatch(FORBIDDEN_WORDS_RE);
  });

  it("sanitizeReply strips <think> tags and removes all K05 §6 forbidden words", () => {
    const dirty =
      "<think>internal reasoning about loan</think>Your GST was submitted, filed, approved, and guaranteed with a business loan.";
    const cleanEn = sanitizeReply(dirty, "en");
    expect(cleanEn).not.toContain("internal reasoning");
    expect(cleanEn).not.toMatch(FORBIDDEN_WORDS_RE);

    const cleanHi = sanitizeReply("Loan approved and submitted", "hi");
    expect(cleanHi).not.toMatch(FORBIDDEN_WORDS_RE);
    expect(cleanHi).toContain("उधार");
  });
});

describe("Gemini & Ollama provider integration (mocked fetch)", () => {
  it("sends thinkingConfig to Gemini, filters thought parts, and sanitizes forbidden words", async () => {
    const s = populatedSession("hinglish");
    const ctx = buildScreenContext(s, profile, { name: "home" }, [], DAY);

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                { thought: true, text: "Hidden thinking notes" },
                { text: "Priya par ₹1,200 baaki hai; unka loan request approved aur filed nahi, bas udhaar follow-up karein." },
              ],
            },
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const cfg: AiConfig = {
      provider: "gemini",
      apiKey: "test-gemini-key",
      model: "gemini-2.5-flash-lite",
      thinkingBudget: 4096,
    };

    const ans = await askAssistant("Kisse follow-up karein?", ctx, cfg);
    expect(ans.source).toBe("llm");
    expect(ans.text).not.toContain("Hidden thinking notes");
    expect(ans.text).not.toMatch(FORBIDDEN_WORDS_RE);
    expect(ans.text).toContain("Priya");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent");
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe("test-gemini-key");
    const sent = JSON.parse(init.body as string);
    expect(sent.generationConfig.thinkingConfig).toEqual({ thinkingBudget: 4096 });
    expect(sent.systemInstruction.parts[0].text).toContain("Sharma Kirana Store");
  });

  it("parses Gemini JSON suggestions and falls back cleanly without apiKey or on error", async () => {
    const s = populatedSession("en");
    const ctx = buildScreenContext(s, profile, { name: "customer", id: "c2" }, [], DAY);

    // No apiKey -> zero fetch calls, local fallback
    const noKeySpy = vi.fn();
    vi.stubGlobal("fetch", noKeySpy);
    const offlineAns = await askAssistant("Who owes me the most?", ctx, { provider: "gemini" });
    expect(offlineAns.source).toBe("local");
    expect(noKeySpy).not.toHaveBeenCalled();

    // Valid Gemini suggestion response
    const sugMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify([
                    { label: "Collect ₹1,200 from Priya", utterance: "Priya paid 1200 rupees", kind: "payment" },
                    { label: "Follow up on submitted loan", utterance: "Summarize Priya", kind: "advice" },
                    { label: "Check today's sales", utterance: "How are today's sales?", kind: "query" },
                  ]),
                },
              ],
            },
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", sugMock);
    const sugs = await generateSuggestions(ctx, { provider: "gemini", apiKey: "test-gemini-key" });
    expect(sugs).toHaveLength(3);
    expect(sugs[1].label).not.toMatch(FORBIDDEN_WORDS_RE);

    // Network failure -> graceful local fallback
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    const fallbackAns = await askAssistant("Who owes me the most?", ctx, {
      provider: "gemini",
      apiKey: "test-gemini-key",
    });
    expect(fallbackAns.source).toBe("local");
    expect(fallbackAns.text).toContain("Priya");
  });

  it("calls Ollama /api/chat, strips <think> blocks, sanitizes, and falls back when unreachable", async () => {
    const s = populatedSession("hinglish");
    const ctx = buildScreenContext(s, profile, { name: "today" }, [], DAY);

    const ollamaMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        message: {
          role: "assistant",
          content: "<think>Checking todayNetPaise</think>Aaj ki bikri ₹1,950 hai. Priya ka loan guaranteed nahi par follow-up zaroori hai.",
        },
      }),
    });
    vi.stubGlobal("fetch", ollamaMock);

    const cfg: AiConfig = {
      provider: "ollama",
      baseUrl: "http://localhost:11434",
    };

    const ans = await askAssistant("Aaj ki bikri kaisi rahi?", ctx, cfg);
    expect(ans.source).toBe("llm");
    expect(ans.text).not.toContain("<think>");
    expect(ans.text).not.toContain("Checking todayNetPaise");
    expect(ans.text).not.toMatch(FORBIDDEN_WORDS_RE);

    expect(ollamaMock).toHaveBeenCalledTimes(1);
    const [url, init] = ollamaMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("http://localhost:11434/api/chat");
    const payload = JSON.parse(init.body as string);
    expect(DEFAULT_OLLAMA_MODEL).toBe("qwen3:4b-instruct");
    expect(payload.model).toBe("qwen3:4b-instruct");
    expect(payload.stream).toBe(false);
    expect(payload.options).toEqual({ temperature: 0.25, repeat_penalty: 1.25 });
    expect(payload.messages[0].role).toBe("system");
    expect(payload.messages[1].content).toBe("Aaj ki bikri kaisi rahi?");

    // Ollama down -> seamless local fallback
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("ECONNREFUSED")));
    const localFallback = await askAssistant("Aaj ki bikri kaisi rahi?", ctx, cfg);
    expect(localFallback.source).toBe("local");
    expect(localFallback.text).toContain("₹1,950");
  });

  it("enforces Devanagari Hindi TTS output, anti-filler rules, chronological accuracy, and first-person suggestions", async () => {
    const hiSession = populatedSession("hi");
    const hiHomeCtx = buildScreenContext(
      hiSession,
      profile,
      { name: "home" },
      [
        { who: "you", text: "आज कितनी बिक्री हुई?" },
        { who: "app", text: "आज की कुल बिक्री ₹1,950 है।" },
      ],
      DAY,
    );

    // 1. Offline local-smart Devanagari answers contain clean Devanagari without stray English UI tokens
    const hiSales = await askAssistant("आज की बिक्री बताओ", hiHomeCtx);
    expect(hiSales.source).toBe("local");
    expect(hiSales.text).toMatch(/[ऀ-ॿ]/);
    expect(hiSales.text).toContain("₹1,950");
    expect(hiSales.text).not.toMatch(/\b(Setup|WhatsApp|SMS|tax not set|issued|home)\b/i);

    const hiTax = await askAssistant("आटे पर जीएसटी टैक्स कितना है?", hiHomeCtx);
    expect(hiTax.text).toMatch(/लेखनी/);
    expect(hiTax.text).not.toMatch(/\b(Setup|GST|HSN|tax not set)\b/);

    const hiBillCtx = buildScreenContext(hiSession, profile, { name: "bill", id: "b2" }, [], DAY);
    const hiBill = await askAssistant("इस बिल का सारांश बताओ", hiBillCtx);
    expect(hiBill.text).toContain("जारी");
    expect(hiBill.text).not.toContain("issued");

    // 2. First-person personalized suggestions across languages (no second-person advice)
    for (const lang of ["hi", "hinglish", "en"] as const) {
      const s = populatedSession(lang);
      const ctx = buildScreenContext(s, profile, { name: "home" }, [], DAY);
      const sugs = await generateSuggestions(ctx);
      expect(sugs.length).toBeGreaterThanOrEqual(3);
      for (const sug of sugs) {
        expect(sug.label).not.toMatch(/\byou should\b|ध्यान दें|आपको|लगाएं/i);
      }
      if (lang === "hi") {
        expect(sugs.some((x) => x.label.includes("Priya") && x.label.includes("₹1,200") && x.label.includes("जमा करो"))).toBe(true);
        expect(sugs.some((x) => x.label.includes("आज का कुल हिसाब बताओ"))).toBe(true);
      }
    }

    // 3. Ollama system prompt & suggestion prompt carry Devanagari, anti-filler, chronological, and first-person rules + options
    const ollamaPromptMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        message: {
          role: "assistant",
          content: JSON.stringify([
            { label: "Priya से ₹1,200 जमा करो", utterance: "Priya ने 1200 रुपये दिए", kind: "payment" },
            { label: "आज का कुल हिसाब बताओ", utterance: "आज का कुल हिसाब बताओ", kind: "query" },
            { label: "मेरा सबसे ज़्यादा बाकी किस पर है?", utterance: "मेरा सबसे ज़्यादा बाकी किस पर है?", kind: "query" },
          ]),
        },
      }),
    });
    vi.stubGlobal("fetch", ollamaPromptMock);

    await generateSuggestions(hiHomeCtx, { provider: "ollama" });
    expect(ollamaPromptMock).toHaveBeenCalledTimes(1);
    const [, init] = ollamaPromptMock.mock.calls[0] as [string, RequestInit];
    const sent = JSON.parse(init.body as string);
    expect(sent.model).toBe("qwen3:4b-instruct");
    expect(sent.options).toEqual({ temperature: 0.25, repeat_penalty: 1.25 });
    const sys: string = sent.messages[0].content;
    const usr: string = sent.messages[1].content;
    expect(sys).toMatch(/Devanagari Hindi/);
    expect(sys).toMatch(/kya aapne kisi ko bata diya\?/i);
    expect(sys).toMatch(/kya main aur kuch madad kar sakta hoon\?/i);
    expect(sys).toMatch(/chronological order/i);
    expect(sys).toMatch(/exact ₹/i);
    expect(usr).toMatch(/FIRST-PERSON/i);
  });
});
