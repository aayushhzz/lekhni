// Model client behind an interface. The only implementation that touches a network is ollamaClient, and it refuses any
// host that is not loopback, so a model request never leaves the machine. Tests use fakeClient and never call fetch.
// Every call has a timeout. Errors never carry the utterance, names or amounts (privacy rule 7).
import { isLoopback, OLLAMA_DEFAULT_URL } from "../intent/ollama";

export class ModelUnavailable extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ModelUnavailable";
  }
}

export interface ChatRequest {
  model: string;
  system: string;
  user: string;
  /** JSON schema the reply must match (sent as Ollama's `format`). */
  schema?: object;
  timeoutMs?: number;
  /** Enable reasoning/thinking tokens (e.g. deepseek-r1). Defaults to false. */
  think?: boolean;
  /** Max tokens to generate. Defaults to 200. */
  numPredict?: number;
}

export interface ModelClient {
  chat(req: ChatRequest): Promise<string>;
  embed(model: string, input: readonly string[], timeoutMs?: number): Promise<number[][]>;
  /** Models the server has installed. Throws ModelUnavailable when the server cannot be reached. */
  installed(timeoutMs?: number): Promise<string[]>;
}

export const DEFAULT_TIMEOUT_MS = 8000;

export interface OllamaOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/** Throws at construction when the URL is not loopback. There is no way to point it at another host. */
export function ollamaClient(opts: OllamaOptions = {}): ModelClient {
  const baseUrl = (opts.baseUrl ?? OLLAMA_DEFAULT_URL).replace(/\/+$/, "");
  if (!isLoopback(baseUrl)) throw new Error("model: refusing a non-local model host");
  const defaultTimeout = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const doFetch = opts.fetchImpl ?? fetch;

  async function call(method: "GET" | "POST", path: string, body: unknown, timeoutMs: number): Promise<unknown> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await doFetch(`${baseUrl}${path}`, {
        method,
        headers: { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctl.signal,
        redirect: "error",
      });
      if (!res.ok) throw new ModelUnavailable(`model: HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (e instanceof ModelUnavailable) throw e;
      throw new ModelUnavailable("model: request failed or timed out");
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    async chat(req) {
      const body = (await call("POST", "/api/chat", {
        model: req.model,
        stream: false,
        think: req.think ?? false,
        format: req.schema,
        options: { temperature: 0, num_predict: req.numPredict ?? 200 },
        messages: [
          { role: "system", content: req.system },
          { role: "user", content: req.user },
        ],
      }, req.timeoutMs ?? defaultTimeout)) as { message?: { content?: string } };
      return body.message?.content ?? "";
    },
    async embed(model, input, timeoutMs) {
      const body = (await call("POST", "/api/embed", { model, input: [...input] }, timeoutMs ?? defaultTimeout)) as {
        embeddings?: number[][];
      };
      return body.embeddings ?? [];
    },
    async installed(timeoutMs) {
      const body = (await call("GET", "/api/tags", undefined, timeoutMs ?? defaultTimeout)) as {
        models?: { name?: string }[];
      };
      return (body.models ?? []).map((m) => m.name ?? "").filter(Boolean);
    },
  };
}

export interface FakeCall {
  kind: "chat" | "embed" | "installed";
  model?: string;
}

/**
 * Test double. `reply` answers chat requests; `vectors` answers embeddings; `installedList` is what the server "has".
 * Setting `down` makes every call throw ModelUnavailable, as a stopped Ollama would.
 */
export function fakeClient(opts: {
  reply?: (req: ChatRequest) => string | Promise<string>;
  vectors?: (text: string) => number[];
  installedList?: string[];
  down?: boolean;
} = {}): ModelClient & { calls: FakeCall[] } {
  const calls: FakeCall[] = [];
  const down = () => {
    if (opts.down) throw new ModelUnavailable("model: unavailable (fake)");
  };
  return {
    calls,
    async chat(req) {
      calls.push({ kind: "chat", model: req.model });
      down();
      return opts.reply ? await opts.reply(req) : "";
    },
    async embed(model, input) {
      calls.push({ kind: "embed", model });
      down();
      return input.map((t) => (opts.vectors ? opts.vectors(t) : [0, 0]));
    },
    async installed() {
      calls.push({ kind: "installed" });
      down();
      return [...(opts.installedList ?? [])];
    },
  };
}
