// Suggestions for a customer from their own bill history: the item and quantity they buy most, offered as one-tap
// choices. A tap sends the utterance text through the normal engine path, so the read-back still asks for a yes.
// Deterministic by default. The suggest model may only pick one of these candidates by number, never write text.
import type { Bill } from "../ledger/types";
import { ModelUnavailable, type ModelClient } from "./client";
import { resolveModel, ROUTES } from "./routing";

export const MIN_COUNT = 2;

export interface Suggestion {
  itemName: string;
  qty: number;
  unit: string;
  /** Times this exact item and quantity appear on the customer's issued bills. */
  count: number;
  /** Rupees from the most recent such line, as a spoken-style string (e.g. "120" or "12.50"). */
  lastRupees: string;
  label: string;
  utterance: string;
}

const paiseToRupees = (paise: number): string => {
  const whole = Math.floor(Math.abs(paise) / 100);
  const frac = Math.abs(paise) % 100;
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, "0")}`;
};

/**
 * Candidates from issued bills of one customer, most frequent first; ties go to the most recent. `bills` must be in
 * the order they were issued (the ledger keeps them that way). A candidate needs at least MIN_COUNT occurrences.
 */
export function historySuggestions(bills: readonly Bill[], customerId: string, customerName: string, limit = 3): Suggestion[] {
  const tally = new Map<string, { itemName: string; qty: number; unit: string; count: number; lastPaise: number; lastIndex: number }>();
  bills.forEach((b, index) => {
    if (b.customerId !== customerId || b.status !== "issued") return;
    for (const line of b.lines) {
      const key = `${line.itemName}\u0000${line.qty}\u0000${line.unit}`;
      const t = tally.get(key) ?? { itemName: line.itemName, qty: line.qty, unit: line.unit, count: 0, lastPaise: 0, lastIndex: -1 };
      t.count += 1;
      if (index >= t.lastIndex) {
        t.lastIndex = index;
        t.lastPaise = line.linePaise;
      }
      tally.set(key, t);
    }
  });
  return [...tally.values()]
    .filter((t) => t.count >= MIN_COUNT)
    .sort((a, b) => b.count - a.count || b.lastIndex - a.lastIndex)
    .slice(0, limit)
    .map((t) => {
      const rupees = paiseToRupees(t.lastPaise);
      const label = `${t.qty} ${t.unit} ${t.itemName}`;
      return {
        itemName: t.itemName,
        qty: t.qty,
        unit: t.unit,
        count: t.count,
        lastRupees: rupees,
        label,
        utterance: `${customerName} ko ${t.qty} ${t.unit} ${t.itemName} ${rupees} rupaye udhaar`,
      };
    });
}

export const PICK_SCHEMA = {
  type: "object",
  properties: { pick: { type: "integer" } },
  required: ["pick"],
} as const;

/**
 * Asks the suggest model which candidate the customer most likely wants now. Returns the chosen index, or 0 (the most
 * frequent) when the model is unavailable, or the reply is not a valid index. Never returns a candidate not in the list.
 */
export async function pickSuggestion(candidates: readonly Suggestion[], client: ModelClient | null): Promise<number> {
  if (candidates.length <= 1 || client === null) return 0;
  try {
    const model = resolveModel("suggest", await client.installed(ROUTES.suggest.timeoutMs));
    if (model === null) return 0;
    const list = candidates.map((c, i) => `${i}: ${c.label} (bought ${c.count} times)`).join("\n");
    const reply = await client.chat({
      model,
      system: "Pick the index of the item the shopkeeper's customer most likely wants now. Reply only with JSON {\"pick\": <index>}.",
      user: list,
      schema: PICK_SCHEMA,
      timeoutMs: ROUTES.suggest.timeoutMs,
    });
    const pick = (JSON.parse(reply) as { pick?: unknown }).pick;
    return typeof pick === "number" && Number.isInteger(pick) && pick >= 0 && pick < candidates.length ? pick : 0;
  } catch (e) {
    if (e instanceof ModelUnavailable || e instanceof SyntaxError) return 0;
    throw e;
  }
}
