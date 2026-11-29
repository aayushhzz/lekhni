// Matching a spoken name to the shop's list by meaning (embeddings). Output is SUGGESTIONS ONLY: the caller asks the
// shopkeeper to choose. Two close matches are never merged (K05 C3), and nothing resolves on its own.
import { ModelUnavailable, type ModelClient } from "./client";
import { resolveModel, ROUTES } from "./routing";

export const SIMILARITY_MIN = 0.75;

export function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na === 0 || nb === 0 ? 0 : dot / (Math.sqrt(na) * Math.sqrt(nb));
}

export interface MeaningMatch {
  name: string;
  score: number;
}

/**
 * Up to three names from `names` whose meaning is close to `query`, best first. Returns [] when the model is down, so
 * the caller falls back to plain matching. Never returns a name that is not in `names`.
 */
export async function nearestByMeaning(query: string, names: readonly string[], client: ModelClient | null): Promise<MeaningMatch[]> {
  if (client === null || names.length === 0) return [];
  try {
    const model = resolveModel("embed", await client.installed(ROUTES.embed.timeoutMs));
    if (model === null) return [];
    const [q, ...rest] = await client.embed(model, [query, ...names], ROUTES.embed.timeoutMs);
    if (!q) return [];
    return names
      .map((name, i) => ({ name, score: cosine(q, rest[i] ?? []) }))
      .filter((m) => m.score >= SIMILARITY_MIN)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);
  } catch (e) {
    if (e instanceof ModelUnavailable) return [];
    throw e;
  }
}
