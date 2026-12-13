// Unit tests for the model layer. No test here reaches a network: ollamaClient gets a fake fetch, and every other test
// uses fakeClient.
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import type { Bill } from "../ledger/types";
import { gate } from "../intent/gate";
import { ModelUnavailable, fakeClient, ollamaClient } from "./client";
import { interpretChat, numbersTraceTo } from "./chat";
import { cosine, nearestByMeaning } from "./embed";
import { aiLine, AI_REPLIES } from "./replies";
import { INSTALLED_MODELS, ROUTES, TASKS, resolveModel } from "./routing";
import { historySuggestions, pickSuggestion } from "./suggest";
import { taskTransport } from "./transport";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe("ollamaClient", () => {
  it("refuses any non-loopback host at construction", () => {
    expect(() => ollamaClient({ baseUrl: "http://192.168.1.20:11434" })).toThrow(/non-local/);
    expect(() => ollamaClient({ baseUrl: "https://example.com" })).toThrow(/non-local/);
    expect(() => ollamaClient({ baseUrl: "http://localhost.evil.com:11434" })).toThrow(/non-local/);
  });

  it("accepts localhost and sends the chat body with no thinking block and the schema as format", async () => {
    const seen: { url: string; body: Record<string, unknown>; redirect: unknown }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen.push({ url, body: JSON.parse(String(init.body)), redirect: init.redirect });
      return ok({ message: { content: '{"ok":true}' } });
    }) as unknown as typeof fetch;
    const c = ollamaClient({ baseUrl: "http://localhost:11434", fetchImpl });
    const schema = { type: "object" };
    const reply = await c.chat({ model: "qwen3:4b-instruct", system: "s", user: "u", schema });
    expect(reply).toBe('{"ok":true}');
    expect(seen[0].url).toBe("http://localhost:11434/api/chat");
    expect(seen[0].body).toMatchObject({ model: "qwen3:4b-instruct", stream: false, think: false, format: schema });
    expect(seen[0].redirect).toBe("error");
  });

  it("maps a timeout, an HTTP error and a network error to ModelUnavailable", async () => {
    const hangs = ((_: string, init: RequestInit) =>
      new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as unknown as typeof fetch;
    await expect(ollamaClient({ timeoutMs: 20, fetchImpl: hangs }).chat({ model: "m", system: "", user: "" })).rejects.toBeInstanceOf(ModelUnavailable);

    const http500 = (async () => new Response("", { status: 500 })) as unknown as typeof fetch;
    await expect(ollamaClient({ fetchImpl: http500 }).installed()).rejects.toBeInstanceOf(ModelUnavailable);

    const refused = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    await expect(ollamaClient({ fetchImpl: refused }).installed()).rejects.toBeInstanceOf(ModelUnavailable);
  });

  it("lists installed models from /api/tags", async () => {
    const fetchImpl = (async () => ok({ models: [{ name: "qwen3:8b" }, { name: "nomic-embed-text:latest" }] })) as unknown as typeof fetch;
    expect(await ollamaClient({ fetchImpl }).installed()).toEqual(["qwen3:8b", "nomic-embed-text:latest"]);
  });
});

describe("routing", () => {
  it("every task names a model the dev Mac has installed, and so does every fallback", () => {
    for (const t of TASKS) {
      expect(INSTALLED_MODELS, `task ${t}`).toContain(ROUTES[t].model);
      if (ROUTES[t].fallback !== null) expect(INSTALLED_MODELS, `fallback of ${t}`).toContain(ROUTES[t].fallback);
    }
  });

  it("uses the fallback when the first model is missing, and null when neither is present", () => {
    expect(resolveModel("chat", ["qwen3:4b-instruct"])).toBe("qwen3:4b-instruct");
    expect(resolveModel("chat", ["qwen3:8b"])).toBe("qwen3:8b");
    expect(resolveModel("embed", ["qwen3:8b"])).toBeNull();
    expect(resolveModel("intent", [])).toBeNull();
    expect(resolveModel("embed", ["nomic-embed-text:latest"])).toBe("nomic-embed-text");
    expect(resolveModel("reason", ["deepseek-r1:8b", "qwen3:8b"])).toBe("deepseek-r1:8b");
    expect(resolveModel("reason", ["qwen3:8b"])).toBe("qwen3:8b");
  });
});

describe("reply lines", () => {
  it("every AI reply key exists in all three languages", () => {
    for (const key of Object.keys(AI_REPLIES)) {
      for (const lang of ["hi", "hinglish", "en"] as const) expect(aiLine(lang, key as keyof typeof AI_REPLIES).length).toBeGreaterThan(0);
    }
  });
});

describe("transport", () => {
  it("routes an intent call to the installed intent model", async () => {
    const c = fakeClient({ installedList: ["qwen3:4b-instruct"], reply: () => '{"action":"navigate"}' });
    const t = taskTransport(c, "intent");
    expect(await t.complete("sys", "user")).toBe('{"action":"navigate"}');
    expect(c.calls.filter((x) => x.kind === "chat")[0].model).toBe("qwen3:4b-instruct");
  });

  it("throws ModelUnavailable when no model for the task is installed", async () => {
    const c = fakeClient({ installedList: [] });
    await expect(taskTransport(c, "chat").complete("s", "u")).rejects.toBeInstanceOf(ModelUnavailable);
  });
});

describe("chat interpretation", () => {
  it("a sentence the parser reads never calls the model", async () => {
    const c = fakeClient({ installedList: ["qwen3:8b"] });
    const r = await interpretChat("mere wale Sharma ji ko do kilo atta bees rupaye udhaar", c);
    expect(r.source).toBe("parser");
    expect(c.calls).toHaveLength(0);
  });

  it("says so in one line and uses the parser when the model is down", async () => {
    const c = fakeClient({ down: true });
    const r = await interpretChat("Gupta ji se paisa lena hai kya", c, "hinglish");
    expect(r.source).toBe("parser");
    expect(r.command.intent).toBe("unknown");
    expect(r.line).toBe(aiLine("hinglish", "fallback_parser"));
  });

  it("says so when no client is configured", async () => {
    const r = await interpretChat("Gupta ji se paisa lena hai kya", null, "en");
    expect(r.line).toBe(aiLine("en", "fallback_parser"));
  });

  it("accepts a restatement the parser reads, marks money low confidence", async () => {
    const c = fakeClient({
      installedList: ["qwen3:8b"],
      reply: () => '{"rewrite":"Gupta ji ka balance batao"}',
    });
    const r = await interpretChat("Gupta ji se paisa lena hai kya", c);
    expect(r.source).toBe("model");
    expect(r.command).toMatchObject({ intent: "query_balance", customer: "Gupta ji" });
  });

  it("refuses a restatement that adds a number the shopkeeper did not say", async () => {
    const c = fakeClient({
      installedList: ["qwen3:8b"],
      reply: () => '{"rewrite":"Gupta ji ko 250 rupaye udhaar"}',
    });
    const r = await interpretChat("Gupta ji se paisa lena hai kya", c);
    expect(r.source).toBe("parser");
    expect(r.command.intent).toBe("unknown");
  });

  it("refuses a restatement the gate would not accept (not one of the known actions)", async () => {
    const c = fakeClient({ installedList: ["qwen3:8b"], reply: () => '{"rewrite":"haan"}' });
    const r = await interpretChat("Gupta ji se paisa lena hai kya", c);
    expect(r.source).toBe("parser");
  });

  it("refuses malformed JSON without a line, since the model did answer", async () => {
    const c = fakeClient({ installedList: ["qwen3:8b"], reply: () => "not json" });
    const r = await interpretChat("Gupta ji se paisa lena hai kya", c);
    expect(r.source).toBe("parser");
    expect(r.line).toBe(aiLine("hinglish", "fallback_parser"));
  });

  it("numbersTraceTo allows only numbers said", () => {
    expect(numbersTraceTo("Sharma ji ko do kilo atta", "Sharma ji ko 2 kilo atta")).toBe(false);
    expect(numbersTraceTo("Sharma ji ko 2 kilo atta", "Sharma ji ko 2 kilo atta")).toBe(true);
    expect(numbersTraceTo("Sharma ji ko do kilo atta", "Sharma ji ko do kilo atta")).toBe(true);
  });

  it("the gate still refuses a money action the parser does not agree with", () => {
    expect(gate({ action: "sale", confidence: 0.9, source: "ai" }, { mode: "propose", utterance: "Gupta ji ka hisaab" }).ok).toBe(false);
  });
});

const bill = (over: Partial<Bill> & { lines: Bill["lines"] }): Bill =>
  ({ id: "b", shopId: "s", fy: "2026-27", number: "n", customerId: "c1", totalPaise: 0, entryId: "e", status: "issued", cancelReason: null, createdAt: "", ...over }) as Bill;
const line = (itemName: string, qty: number, unit: string, linePaise: number) =>
  ({ itemName, qty, unit, qtyBase: qty, perUnitBase: 1, unitPricePaise: 0, taxRatePercent: null, taxablePaise: 0, taxPaise: 0, linePaise });

describe("suggestions from history", () => {
  const bills = [
    bill({ lines: [line("atta", 2, "kg", 12000)] }),
    bill({ lines: [line("chai", 1, "pc", 500), line("atta", 2, "kg", 12500)] }),
    bill({ customerId: "other", lines: [line("dal", 1, "kg", 9000)] }),
    bill({ status: "cancelled", lines: [line("dal", 1, "kg", 9000), line("dal", 1, "kg", 9000)] }),
  ];

  it("offers the item and quantity bought at least twice, most frequent first, with the last price", () => {
    const s = historySuggestions(bills, "c1", "Sharma ji");
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ itemName: "atta", qty: 2, unit: "kg", count: 2, lastRupees: "125" });
    expect(s[0].utterance).toBe("Sharma ji ko 2 kg atta 125 rupaye udhaar");
  });

  it("ignores other customers and cancelled bills", () => {
    expect(historySuggestions(bills, "other", "Gupta ji")).toEqual([]);
  });

  it("the suggestion utterance parses to a sale with the same item and amount", async () => {
    const { parse } = await import("../parser/parse");
    const s = historySuggestions(bills, "c1", "Sharma ji")[0];
    expect(parse(s.utterance)).toMatchObject({ intent: "sale", customer: "Sharma ji", amountPaise: 12500, credit: true });
  });

  it("pickSuggestion returns the model's pick, or 0 for an out-of-range or unavailable reply", async () => {
    const cands = [
      { itemName: "a", qty: 1, unit: "kg", count: 3, lastRupees: "1", label: "1 kg a", utterance: "x" },
      { itemName: "b", qty: 1, unit: "kg", count: 2, lastRupees: "1", label: "1 kg b", utterance: "y" },
    ];
    expect(await pickSuggestion(cands, fakeClient({ installedList: ["qwen3:8b"], reply: () => '{"pick":1}' }))).toBe(1);
    expect(await pickSuggestion(cands, fakeClient({ installedList: ["qwen3:8b"], reply: () => '{"pick":7}' }))).toBe(0);
    expect(await pickSuggestion(cands, fakeClient({ down: true }))).toBe(0);
    expect(await pickSuggestion(cands, null)).toBe(0);
  });
});

describe("meaning matching", () => {
  it("cosine is 1 for parallel vectors, 0 for orthogonal and for zero vectors", () => {
    expect(cosine([1, 2], [2, 4])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBe(0);
    expect(cosine([0, 0], [1, 1])).toBe(0);
  });

  it("returns only names above the threshold, best first, never a name not in the list", async () => {
    const vec: Record<string, number[]> = { "chawal": [1, 0], "rice": [0.99, 0.1], "dal": [0, 1], "cheeni": [0.1, 1] };
    const c = fakeClient({ installedList: ["nomic-embed-text"], vectors: (t) => vec[t] ?? [0.5, 0.5] });
    const m = await nearestByMeaning("chawal", ["rice", "dal", "cheeni"], c);
    expect(m.map((x) => x.name)).toEqual(["rice"]);
  });

  it("returns [] when the model is down or no embed model is installed", async () => {
    expect(await nearestByMeaning("x", ["y"], fakeClient({ down: true }))).toEqual([]);
    expect(await nearestByMeaning("x", ["y"], fakeClient({ installedList: ["qwen3:8b"] }))).toEqual([]);
  });
});

describe("thinking and output limits per route (K28 §1)", () => {
  it("reason thinks with a 700-token cap; intent does not think", () => {
    expect(ROUTES.reason).toMatchObject({ model: "deepseek-r1:8b", fallback: "qwen3:8b", think: true, numPredict: 700 });
    expect(ROUTES.intent).toMatchObject({ model: "qwen3:4b-instruct", fallback: "qwen3:8b", think: false });
  });

  it("taskTransport passes the route's think and numPredict to the client", async () => {
    const seen: { think?: boolean; numPredict?: number; model: string }[] = [];
    const c = fakeClient({
      installedList: ["deepseek-r1:8b"],
      reply: (req) => {
        seen.push({ think: req.think, numPredict: req.numPredict, model: req.model });
        return "{}";
      },
    });
    await taskTransport(c, "reason").complete("s", "u");
    expect(seen[0]).toEqual({ think: true, numPredict: 700, model: "deepseek-r1:8b" });
  });
});

describe("TTS voice server health (K28 §3)", () => {
  // Loads the server module in Python without binding a port. Skipped when python3 is missing.
  const hasPython = (() => {
    try {
      execFileSync("python3", ["--version"], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  })();

  it.skipIf(!hasPython)("HEALTH_PAYLOAD reports ok, an engine name, and voices, with no network", () => {
    const code = [
      "import sys, json",
      "sys.path.insert(0, 'scripts')",
      "import tts_server as t",
      "print(json.dumps(t.HEALTH_PAYLOAD))",
    ].join("\n");
    const out = execFileSync("python3", ["-c", code], { cwd: process.cwd(), encoding: "utf8" });
    const h = JSON.parse(out) as { ok: boolean; engine: string; voices: { hi: string; en: string } };
    expect(h.ok).toBe(true);
    expect(["kokoro-82m", "edge-tts"]).toContain(h.engine);
    expect(h.voices.hi).toMatch(/^(hf_alpha|hi-IN-SwaraNeural)$/);
    expect(h.voices.en).toMatch(/^(af_heart|en-IN-NeerjaExpressiveNeural)$/);
  });
});
