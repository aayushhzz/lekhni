// Model routing: one row per AI task. A task names the model it wants and one fallback. resolveModel picks the first
// one the server has installed, or null (the caller then falls back to the deterministic parser and says so).
// Change a row here and the test in routing.test.ts checks it still names an installed model.
export const TASKS = ["intent", "chat", "suggest", "embed", "advisor", "reason"] as const;
export type ModelTask = (typeof TASKS)[number];

export interface Route {
  model: string;
  fallback: string | null;
  timeoutMs: number;
  why: string;
  /** Reasoning tokens on (deepseek-r1) or off (qwen3 labelling). Defaults to off. */
  think?: boolean;
  /** Max tokens to generate. Unset means the client default. */
  numPredict?: number;
}

export const ROUTES: Record<ModelTask, Route> = {
  intent: {
    model: "qwen3:4b-instruct",
    fallback: "qwen3:8b",
    timeoutMs: 8000,
    think: false,
    why: "Labels one utterance with one action from a fixed list (navigation, queries). Small, fast, deterministic.",
  },
  chat: {
    model: "qwen3:8b",
    fallback: "qwen3:4b-instruct",
    timeoutMs: 15000,
    why: "Restates free speech in the parser's grammar (Hinglish, mixed script). Needs more language skill than labelling.",
  },
  suggest: {
    model: "qwen3:8b",
    fallback: "qwen3:4b-instruct",
    timeoutMs: 10000,
    why: "Picks one of the history candidates for a customer. Only chooses among given options.",
  },
  advisor: {
    model: "deepseek-r1:8b",
    fallback: "qwen3:8b",
    timeoutMs: 20000,
    why: "Picks, ranks and phrases K23 suggestions from a context pack of ids and computed facts. Never computes a figure.",
  },
  embed: {
    model: "nomic-embed-text",
    fallback: null,
    timeoutMs: 5000,
    why: "Matches a spoken item or customer name to the shop's list by meaning. Suggests only; never resolves on its own.",
  },
  reason: {
    model: "deepseek-r1:8b",
    fallback: "qwen3:8b",
    timeoutMs: 20000,
    think: true,
    numPredict: 700,
    why: "Financial reasoning for Business Advisor (K23) and complex account Q&A. Outputs verified JSON only.",
  },
};

/** The models installed on the development Mac (ollama list). Routes must name one of these. */
export const INSTALLED_MODELS: readonly string[] = ["qwen3:8b", "qwen3:4b-instruct", "nomic-embed-text", "deepseek-r1:8b"];

// Ollama lists "name" as "name:latest"; a route written without the tag matches it.
const bare = (name: string) => name.replace(/:latest$/, "");

/** The model to call for a task, given what the server has installed; null when neither route model is present. */
export function resolveModel(task: ModelTask, installed: readonly string[]): string | null {
  const have = new Set(installed.map(bare));
  const r = ROUTES[task];
  if (have.has(bare(r.model))) return r.model;
  if (r.fallback !== null && have.has(bare(r.fallback))) return r.fallback;
  return null;
}
