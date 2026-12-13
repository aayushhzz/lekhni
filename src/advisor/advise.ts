// K23 §3–§6. The advisor's one entry point. The rule floor always runs. A model, when one is reachable, may rephrase
// floor suggestions, reorder them, or add new ones, and every model suggestion must pass the schema check (S3) and the
// verifier (§6). A failing one is replaced by its floor version, or dropped. Nothing here writes (S1).
import type { Lang } from "../engine/types";
import { ModelUnavailable, type ModelClient } from "../model/client";
import { resolveModel } from "../model/routing";
import { ADVISOR_CONFIG, type AdvisorConfig } from "./config";
import type { AdvisorMemory } from "./memory";
import { rankSuggestions, withoutDismissed } from "./memory";
import { type ContextPack } from "./pack";
import { ADVICE_SCHEMA, SYSTEM_PROMPT, userMessage } from "./prompt";
import { OPENS, PARAM_KEYS, SUGGESTION_TYPES, ruleSuggestions, typeAllows, type Action, type Opens, type Suggestion, type SuggestionType } from "./rules";
import { verify } from "./verify";

export interface Advice {
  /** "model" when a reply was read; "basic" when the rule floor alone is shown (the app says so). */
  mode: "model" | "basic";
  shown: Suggestion[];
  more: number;
  /** Model suggestions dropped by the schema check or the verifier. Counted only; no text kept. */
  dropped: number;
}

const KEYS = ["id", "type", "factIds", "reason", "action", "priority"] as const;
const ACTION_KEYS = ["opens", "params"] as const;
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
const exactKeys = (x: Record<string, unknown>, keys: readonly string[]): boolean =>
  Object.keys(x).length === keys.length && keys.every((k) => Object.prototype.hasOwnProperty.call(x, k));

/** S3: a closed schema. Unknown fact, extra field, unknown type or action, or a parameter outside its flow: null. */
export function validateSuggestion(raw: unknown, pack: ContextPack): Suggestion | null {
  if (!isObj(raw) || !exactKeys(raw, KEYS)) return null;
  const { id, type, factIds, reason, action, priority } = raw;
  if (typeof id !== "string" || id === "") return null;
  if (typeof type !== "string" || !(SUGGESTION_TYPES as readonly string[]).includes(type)) return null;
  if (!Array.isArray(factIds) || factIds.length === 0) return null;
  const byId = new Map(pack.facts.map((f) => [f.id, f]));
  if (!factIds.every((f): f is string => typeof f === "string" && byId.has(f))) return null;
  const cited = factIds.map((f) => byId.get(f as string)!);
  if (!typeAllows(type as SuggestionType, cited)) return null;
  if (typeof reason !== "string" || reason.trim() === "" || /[\r\n]/.test(reason)) return null;
  if (!isObj(action) || !exactKeys(action, ACTION_KEYS)) return null;
  const { opens, params } = action;
  if (typeof opens !== "string" || !(OPENS as readonly string[]).includes(opens)) return null;
  if (!isObj(params)) return null;
  const allowed = PARAM_KEYS[opens as Opens];
  const subjects = new Set(cited.map((f) => f.subject));
  for (const [k, v] of Object.entries(params)) {
    if (!allowed.includes(k) || typeof v !== "string" || !subjects.has(v)) return null;
  }
  if (typeof priority !== "number" || !Number.isInteger(priority) || priority < 1 || priority > 5) return null;
  const out: Suggestion = {
    id, type: type as SuggestionType, factIds: factIds as string[], reason,
    action: { opens: opens as Opens, params: params as Record<string, string> } as Action, priority,
  };
  return out;
}

const key = (s: Suggestion): string => `${s.type}|${[...s.factIds].sort().join(",")}`;

/** One reply read as the schema list, or null. Strips <think> blocks first (K05 §6). */
export function parseReply(reply: string): unknown[] | null {
  try {
    const obj = JSON.parse(reply.replace(/<think>[\s\S]*?<\/think>/g, "")) as unknown;
    return isObj(obj) && Array.isArray(obj.suggestions) ? obj.suggestions : null;
  } catch {
    return null;
  }
}

/** Asks the routed model. Null when no model is usable: down, not installed, timed out, or invalid JSON twice. */
async function askModel(client: ModelClient, pack: ContextPack, lang: Lang, timeoutMs: number): Promise<unknown[] | null> {
  try {
    const model = resolveModel("advisor", await client.installed(timeoutMs));
    if (model === null) return null;
    for (let attempt = 0; attempt < 2; attempt++) {
      const reply = await client.chat({
        model, system: SYSTEM_PROMPT, user: userMessage(pack, lang), schema: ADVICE_SCHEMA, timeoutMs,
      });
      const list = parseReply(reply);
      if (list !== null) return list;
    }
    return null;
  } catch (e) {
    if (e instanceof ModelUnavailable) return null;
    throw e;
  }
}

export async function advise(input: {
  pack: ContextPack;
  names: ReadonlyMap<string, string>;
  lang: Lang;
  memory: AdvisorMemory;
  /** null when there is no client (for example a non-local host was refused at construction). */
  client: ModelClient | null;
  config?: AdvisorConfig;
}): Promise<Advice> {
  const config = input.config ?? ADVISOR_CONFIG;
  const floor = ruleSuggestions(input.pack, input.names, input.lang);
  let candidates = floor;
  let mode: Advice["mode"] = "basic";
  let dropped = 0;

  const raw = input.client === null ? null
    : await askModel(input.client, input.pack, input.lang, config.timeoutMs.value);
  if (raw !== null) {
    mode = "model";
    const merged = new Map(floor.map((s) => [key(s), s]));
    for (const r of raw) {
      const s = validateSuggestion(r, input.pack);
      if (s === null || verify(s, input.pack, input.names) !== null) {
        dropped += 1;
        continue;
      }
      merged.set(key(s), s);   // a verified model version replaces its floor version; the floor stays where there is none
    }
    candidates = [...merged.values()];
  }

  const ranked = rankSuggestions(withoutDismissed(candidates, input.pack, input.memory), input.memory, config);
  const shown = ranked.slice(0, config.maxShown.value);
  return { mode, shown, more: ranked.length - shown.length, dropped };
}
