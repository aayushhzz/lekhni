// K23 §3, §7. Per-shop memory is counters only: accepted, dismissed and snoozed per suggestion type and per subject
// (fact id). No raw text is stored. Pure: every function returns a new value. Ranking changes the order, never the facts.
import type { ContextPack } from "./pack";
import type { Suggestion } from "./rules";
import { ADVISOR_CONFIG, type AdvisorConfig } from "./config";

export type Outcome = "accepted" | "dismissed" | "snoozed";

export interface Counter { accepted: number; dismissed: number; snoozed: number; dismissStreak: number }

export interface AdvisorMemory {
  byType: Record<string, Counter>;
  bySubject: Record<string, Counter>;
  /** fact id -> the fact's fingerprint when the owner dismissed it. The suggestion returns only when the inputs change (K22 §3c). */
  dismissed: Record<string, string>;
}

const zero = (): Counter => ({ accepted: 0, dismissed: 0, snoozed: 0, dismissStreak: 0 });

export const emptyMemory = (): AdvisorMemory => ({ byType: {}, bySubject: {}, dismissed: {} });

/** The inputs a fact was built from. A dismissed fact returns only when this changes. */
export function fingerprint(pack: ContextPack, factId: string): string {
  const f = pack.facts.find((x) => x.id === factId);
  return f ? JSON.stringify(f.values) : "";
}

const bump = (c: Counter | undefined, outcome: Outcome): Counter => {
  const n = { ...(c ?? zero()) };
  if (outcome === "accepted") { n.accepted += 1; n.dismissStreak = 0; }
  else if (outcome === "dismissed") { n.dismissed += 1; n.dismissStreak += 1; }
  else n.snoozed += 1;
  return n;
};

export function recordOutcome(m: AdvisorMemory, s: Suggestion, outcome: Outcome, pack: ContextPack): AdvisorMemory {
  const bySubject = { ...m.bySubject };
  for (const id of s.factIds) bySubject[id] = bump(bySubject[id], outcome);
  const dismissed = { ...m.dismissed };
  if (outcome === "dismissed") for (const id of s.factIds) dismissed[id] = fingerprint(pack, id);
  return { byType: { ...m.byType, [s.type]: bump(m.byType[s.type], outcome) }, bySubject, dismissed };
}

/** Drops a suggestion when every fact it cites was dismissed and none of those facts has changed since. */
export function withoutDismissed(list: readonly Suggestion[], pack: ContextPack, m: AdvisorMemory): Suggestion[] {
  return list.filter((s) => !s.factIds.every((id) => m.dismissed[id] !== undefined && m.dismissed[id] === fingerprint(pack, id)));
}

/**
 * Order by priority first. A type or subject dismissed in a row (at the configured streak) moves down; an accepted
 * type moves up within its priority band. The facts behind each suggestion are untouched.
 */
export function rankSuggestions(list: readonly Suggestion[], m: AdvisorMemory, config: AdvisorConfig = ADVISOR_CONFIG): Suggestion[] {
  const limit = config.dismissStreak.value;
  const key = (s: Suggestion): number => {
    const t = m.byType[s.type] ?? zero();
    const subjectDown = s.factIds.some((id) => (m.bySubject[id]?.dismissStreak ?? 0) >= limit);
    return s.priority * 10
      + (t.dismissStreak >= limit ? 15 : 0)
      + (subjectDown ? 15 : 0)
      - Math.min(t.accepted, 3) * 2;
  };
  return [...list].sort((a, b) => key(a) - key(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
