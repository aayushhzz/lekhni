// K23 §6. Strict verifier for model-generated Business Advisor suggestions.
import {
  ACTION_OPENS,
  SUGGESTION_TYPES,
  type AdvisorSuggestion,
  type ContextPack,
  type Fact,
} from "./types";

const FORBIDDEN_RE = /\b(submitted|filed|approved|guaranteed|loan|borrow|karz|police|court|legal action|dhamki)\b/i;
const CAUSAL_RE = /\b(isliye|kyunki|because|caused by|due to)\b/i;
const NUMBER_RE = /\d[\d,]*(?:\.\d+)?/g;

const ALLOWED_KEYS = new Set(["id", "type", "factIds", "reason", "action", "priority"]);

function allowedNumbersForFacts(facts: readonly Fact[]): Set<string> {
  const nums = new Set<string>();
  for (const f of facts) {
    for (const [k, v] of Object.entries(f.values)) {
      if (typeof v !== "number") continue;
      if (k.endsWith("Paise")) {
        const abs = Math.abs(v);
        const whole = Math.floor(abs / 100);
        const frac = abs % 100;
        nums.add(String(whole));
        if (frac > 0) nums.add(`${whole}.${String(frac).padStart(2, "0")}`);
      } else {
        nums.add(String(Math.abs(v)));
      }
    }
    // Allow calendar day/year numbers from dueDate (e.g. 2026-12-20)
    if (typeof f.values.dueDate === "string") {
      for (const part of f.values.dueDate.split("-")) nums.add(String(Number(part)));
    }
  }
  return nums;
}

function numbersInText(text: string): string[] {
  const withoutPlaceholders = text.replace(/\{\{[^}]+\}\}/g, " ");
  const matches = withoutPlaceholders.match(NUMBER_RE) ?? [];
  return matches.map((m) => {
    const clean = m.replace(/,/g, "");
    return clean.includes(".") ? clean.replace(/\.00$/, "") : String(Number(clean));
  });
}

function resolveLabels(reason: string, cited: readonly Fact[], pack: ContextPack): string {
  let out = reason;
  for (const f of cited) {
    const label = pack.subjectLabels[f.subject];
    if (label) {
      out = out.replaceAll(`{{${f.subject}}}`, label).replaceAll(f.subject, label);
    }
  }
  return out;
}

export interface VerifyOutcome {
  verified: AdvisorSuggestion[];
  droppedCount: number;
}

export function verifyModelSuggestions(
  rawList: unknown,
  pack: ContextPack,
): VerifyOutcome {
  if (!Array.isArray(rawList)) return { verified: [], droppedCount: 1 };

  const factById = new Map(pack.facts.map((f) => [f.id, f]));
  const typeSet = new Set<string>(SUGGESTION_TYPES);
  const openSet = new Set<string>(ACTION_OPENS);

  const verified: AdvisorSuggestion[] = [];
  let droppedCount = 0;

  for (const item of rawList) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      droppedCount += 1;
      continue;
    }
    const rec = item as Record<string, unknown>;
    // S3: no extra fields
    if (Object.keys(rec).some((k) => !ALLOWED_KEYS.has(k))) {
      droppedCount += 1;
      continue;
    }

    const type = rec.type;
    const factIds = rec.factIds;
    const reason = rec.reason;
    const action = rec.action as Record<string, unknown> | undefined;
    const priority = typeof rec.priority === "number" && rec.priority >= 1 && rec.priority <= 5 ? Math.round(rec.priority) : 3;

    if (
      typeof type !== "string" || !typeSet.has(type) ||
      !Array.isArray(factIds) || factIds.length === 0 ||
      !factIds.every((id) => typeof id === "string" && factById.has(id)) ||
      typeof reason !== "string" || reason.trim().length === 0 ||
      !action || typeof action !== "object" ||
      typeof action.opens !== "string" || !openSet.has(action.opens)
    ) {
      droppedCount += 1;
      continue;
    }

    const cited = factIds.map((id) => factById.get(id as string)!);

    // S2: remind only if overdue fact is eligible
    if (type === "remind" && cited.some((f) => f.kind === "overdue" && f.values.eligible !== true)) {
      droppedCount += 1;
      continue;
    }

    // V3: forbidden or threat words
    if (FORBIDDEN_RE.test(reason)) {
      droppedCount += 1;
      continue;
    }

    // V4: causal claims only when causalNote is set
    if (CAUSAL_RE.test(reason) && !cited.some((f) => f.causalNote === true)) {
      droppedCount += 1;
      continue;
    }

    // V1: every number in reason must match a number in the cited facts
    const allowedNums = allowedNumbersForFacts(cited);
    const usedNums = numbersInText(reason);
    if (usedNums.some((n) => !allowedNums.has(n))) {
      droppedCount += 1;
      continue;
    }

    const params: Record<string, string> = {};
    if (action.params && typeof action.params === "object" && !Array.isArray(action.params)) {
      for (const [k, v] of Object.entries(action.params as Record<string, unknown>)) {
        if (typeof v === "string") params[k] = v;
      }
    }

    verified.push({
      id: typeof rec.id === "string" && rec.id ? rec.id : `model:${cited[0].id}`,
      type: type as AdvisorSuggestion["type"],
      factIds: factIds as string[],
      reason: resolveLabels(reason.trim(), cited, pack),
      action: { opens: action.opens as AdvisorSuggestion["action"]["opens"], params },
      priority,
      source: "model",
    });
  }

  return { verified, droppedCount };
}
