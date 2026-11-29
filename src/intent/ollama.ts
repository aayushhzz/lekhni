// Local model transport for the AI interpreter, via Ollama. Loopback only: the request can never leave the machine.
// The answer is constrained to the action list by a JSON schema, so the model cannot name an action outside it.
// `fetchImpl` is injectable so tests run with a fake fetch and never touch the network.
import { AI_ACTION_NAMES, SCREENS } from "./types";
import type { AiTransport } from "./ai";

export const OLLAMA_DEFAULT_URL = "http://localhost:11434";
export const OLLAMA_DEFAULT_MODEL = "qwen3:4b-instruct";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export function isLoopback(baseUrl: string): boolean {
  try {
    return LOOPBACK.has(new URL(baseUrl).hostname);
  } catch {
    return false;
  }
}

/** The shape the model must answer in. Only these fields reach the gate. */
export const REPLY_SCHEMA = {
  type: "object",
  properties: {
    // "none" is the model's abstain choice. The gate refuses it (not an action), so the deterministic path decides.
    action: { type: "string", enum: [...AI_ACTION_NAMES, "none"] },
    view: { type: "string", enum: [...SCREENS, "none"] },
    confidence: { type: "number" },
  },
  required: ["action", "view", "confidence"],
} as const;

export interface OllamaOptions {
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

export function ollamaTransport(opts: OllamaOptions = {}): AiTransport {
  const baseUrl = opts.baseUrl ?? OLLAMA_DEFAULT_URL;
  if (!isLoopback(baseUrl)) throw new Error("intent: local model must be on loopback");
  const model = opts.model ?? OLLAMA_DEFAULT_MODEL;
  const timeoutMs = opts.timeoutMs ?? 8000;
  const doFetch = opts.fetchImpl ?? fetch;
  return {
    async complete(system, user) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const res = await doFetch(`${baseUrl}/api/chat`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          signal: ctl.signal,
          body: JSON.stringify({
            model,
            stream: false,
            think: false,
            format: REPLY_SCHEMA,
            options: { temperature: 0, num_predict: 80 },
            messages: [
              { role: "system", content: system },
              { role: "user", content: user },
            ],
          }),
        });
        if (!res.ok) throw new Error(`intent: local model HTTP ${res.status}`);
        const body = (await res.json()) as { message?: { content?: string } };
        return body.message?.content ?? "";
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
