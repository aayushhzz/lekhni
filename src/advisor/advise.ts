// K23 §5. Local Business Advisor orchestrator (deepseek-r1:8b -> qwen3:8b -> deterministic rule floor).
import type { Lang } from "../engine/types";
import type { ModelClient } from "../model/client";
import { resolveModel, ROUTES } from "../model/routing";
import { ruleFloorSuggestions, sortWithMemory } from "./rules";
import {
  ACTION_OPENS,
  SUGGESTION_TYPES,
  type AdvisorMemory,
  type AdvisorResult,
  type AdvisorSuggestion,
  type ContextPack,
} from "./types";
import { verifyModelSuggestions } from "./verify";

export const MAX_SHOWN_SUGGESTIONS = 3;

export const ADVISOR_SCHEMA = {
  type: "object",
  properties: {
    suggestions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          type: { type: "string", enum: [...SUGGESTION_TYPES] },
          factIds: { type: "array", items: { type: "string" } },
          reason: { type: "string" },
          action: {
            type: "object",
            properties: {
              opens: { type: "string", enum: [...ACTION_OPENS] },
              params: { type: "object" },
            },
            required: ["opens", "params"],
          },
          priority: { type: "integer" },
        },
        required: ["id", "type", "factIds", "reason", "action", "priority"],
      },
    },
  },
  required: ["suggestions"],
} as const;

function stripThink(raw: string): string {
  return raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

function buildSystemPrompt(lang: Lang): string {
  const langLabel = lang === "hi" ? "Hindi (Devanagari)" : lang === "hinglish" ? "Hinglish" : "concise Indian English";
  return [
    `You are a financial intelligence advisor for an Indian small business. Reply in ${langLabel}.`,
    "You receive a JSON ContextPack of verified accounting facts (with subject IDs, never names or phones).",
    "Pick up to 3 highest-impact next steps. Rules:",
    "1. Every number (rupees in ₹, days, percentages, counts) in `reason` MUST match the cited fact values exactly. Remember *Paise values are paise (divide by 100 for ₹).",
    "2. Use `{{subject}}` (e.g. `{{demo-c1}}`) when referring to a customer/subject ID from a fact.",
    "3. Never invent numbers, never claim GST filing/approval, never suggest loans or borrowing, never use threats.",
    "4. Output ONLY JSON matching the schema: {\"suggestions\": [...]}",
  ].join("\n");
}

function mergeWithFloor(
  verified: AdvisorSuggestion[],
  floor: AdvisorSuggestion[],
  memory?: AdvisorMemory,
): AdvisorSuggestion[] {
  const byFact = new Map<string, AdvisorSuggestion>();
  for (const s of verified) {
    const key = s.factIds[0];
    if (key && !byFact.has(key)) byFact.set(key, s);
  }
  for (const f of floor) {
    const key = f.factIds[0];
    if (key && !byFact.has(key)) byFact.set(key, f);
  }
  return sortWithMemory([...byFact.values()], memory);
}

export async function advise(
  pack: ContextPack,
  opts: {
    client: ModelClient | null;
    lang?: Lang;
    memory?: AdvisorMemory;
    dismissedFactIds?: readonly string[];
  },
): Promise<AdvisorResult> {
  const lang = opts.lang ?? "en";
  const dismissed = new Set(opts.dismissedFactIds ?? []);
  const activeFacts = pack.facts.filter((f) => !dismissed.has(f.id));
  const activePack: ContextPack = { ...pack, facts: activeFacts };

  const floor = ruleFloorSuggestions(activePack, lang, opts.memory);
  if (activeFacts.length === 0 || opts.client === null) {
    return {
      suggestions: floor.slice(0, MAX_SHOWN_SUGGESTIONS),
      totalAvailable: floor.length,
      mode: "basic",
      modelUsed: null,
      droppedByVerifier: 0,
    };
  }

  try {
    const installed = await opts.client.installed(ROUTES.reason.timeoutMs);
    const model = resolveModel("reason", installed);
    if (!model) {
      return {
        suggestions: floor.slice(0, MAX_SHOWN_SUGGESTIONS),
        totalAvailable: floor.length,
        mode: "basic",
        modelUsed: null,
        droppedByVerifier: 0,
      };
    }

    // Serialise ONLY facts (never subjectLabels / PII) to the model.
    const payload = JSON.stringify({ asOf: activePack.asOf, facts: activePack.facts });
    const raw = await opts.client.chat({
      model,
      system: buildSystemPrompt(lang),
      user: payload,
      schema: ADVISOR_SCHEMA,
      timeoutMs: ROUTES.reason.timeoutMs,
      think: model.startsWith("deepseek-r1"),
      numPredict: 700,
    });

    const parsed = JSON.parse(stripThink(raw)) as { suggestions?: unknown };
    const { verified, droppedCount } = verifyModelSuggestions(parsed.suggestions, activePack);
    if (verified.length === 0) {
      return {
        suggestions: floor.slice(0, MAX_SHOWN_SUGGESTIONS),
        totalAvailable: floor.length,
        mode: "basic",
        modelUsed: model,
        droppedByVerifier: droppedCount,
      };
    }

    const merged = mergeWithFloor(verified, floor, opts.memory);
    return {
      suggestions: merged.slice(0, MAX_SHOWN_SUGGESTIONS),
      totalAvailable: merged.length,
      mode: "model",
      modelUsed: model,
      droppedByVerifier: droppedCount,
    };
  } catch {
    return {
      suggestions: floor.slice(0, MAX_SHOWN_SUGGESTIONS),
      totalAvailable: floor.length,
      mode: "basic",
      modelUsed: null,
      droppedByVerifier: 0,
    };
  }
}
