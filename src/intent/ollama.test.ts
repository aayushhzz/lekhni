// Local-model transport: loopback only, schema-constrained, opt-in by env. Uses a fake fetch: no network in tests.
import { describe, expect, it, vi } from "vitest";
import { aiInterpreterFromEnv, AI_PROVIDER_ENV } from "./ai";
import { isLoopback, ollamaTransport, REPLY_SCHEMA } from "./ollama";
import { AI_ACTION_NAMES, SCREENS } from "./types";
import { interpret } from "./interpret";
import { gate } from "./gate";

function fakeFetch(content: string) {
  return vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    new Response(JSON.stringify({ message: { content } }), { status: 200, headers: { "content-type": "application/json" } }),
  );
}

describe("ollama transport", () => {
  it("accepts only loopback hosts", () => {
    expect(isLoopback("http://localhost:11434")).toBe(true);
    expect(isLoopback("http://127.0.0.1:11434")).toBe(true);
    expect(isLoopback("http://[::1]:11434")).toBe(true);
    expect(isLoopback("https://api.example.com")).toBe(false);
    expect(() => ollamaTransport({ baseUrl: "https://api.example.com", fetchImpl: fakeFetch("{}") })).toThrow(/loopback/);
  });

  it("posts to /api/chat with the reply schema, no streaming, no thinking", async () => {
    const f = fakeFetch("{}");
    await ollamaTransport({ fetchImpl: f as unknown as typeof fetch }).complete("sys", "user text");
    const [url, init] = f.mock.calls[0];
    expect(String(url)).toBe("http://localhost:11434/api/chat");
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({ stream: false, think: false, format: REPLY_SCHEMA });
    expect(body.messages).toEqual([{ role: "system", content: "sys" }, { role: "user", content: "user text" }]);
  });

  it("the schema allows only AI actions and screens, and requires a view", () => {
    expect(REPLY_SCHEMA.properties.action.enum).toEqual([...AI_ACTION_NAMES, "none"]);
    expect(REPLY_SCHEMA.properties.view.enum).toEqual([...SCREENS, "none"]);
    expect(REPLY_SCHEMA.required).toContain("view");
    expect(REPLY_SCHEMA.properties.action.enum).not.toContain("set_theme");
  });
});

describe("opt-in by environment", () => {
  it("LEKHNI_INTERPRETER=ollama turns on the local model with no key", async () => {
    const f = fakeFetch(JSON.stringify({ action: "navigate", view: "bills", confidence: 0.95 }));
    const local = ollamaTransport({ fetchImpl: f as unknown as typeof fetch });
    const ai = aiInterpreterFromEnv({ [AI_PROVIDER_ENV]: "ollama" }, undefined, local);
    expect(ai).not.toBeNull();
    const p = await interpret("dukaan ka haal batao", [], ai);
    expect(p).toMatchObject({ action: "navigate", view: "bills", source: "ai" });
  });

  it("without the opt-in, the local transport is never called", async () => {
    const f = fakeFetch("{}");
    const local = ollamaTransport({ fetchImpl: f as unknown as typeof fetch });
    expect(aiInterpreterFromEnv({}, undefined, local)).toBeNull();
    expect(aiInterpreterFromEnv({ [AI_PROVIDER_ENV]: "off" }, undefined, local)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it("a view of none on a navigate is refused by the gate", () => {
    expect(gate({ action: "navigate", view: "none", confidence: 0.9, source: "ai" }, { mode: "propose" }))
      .toEqual({ ok: false, reason: "unknown_screen" });
  });

  it("the AI may label a read-only query from a paraphrase the parser misses", () => {
    expect(gate({ action: "query_daily_total", confidence: 0.9, source: "ai" }, { mode: "propose", utterance: "aaj ki kamai kitni hui" }).ok).toBe(true);
  });

  it("the AI still cannot propose a money write the parser does not agree with", () => {
    expect(gate({ action: "undo", confidence: 0.99, source: "ai" }, { mode: "propose", utterance: "aaj ki kamai kitni hui" }))
      .toEqual({ ok: false, reason: "action_mismatch" });
  });
});
