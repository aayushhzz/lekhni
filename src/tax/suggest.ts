// Tax-rate SUGGESTIONS from the dated CBIC snapshot (cbicSnapshot.json). Pure: no fetch, no Date.now(). The snapshot is
// passed in or defaults to the shipped file. A suggestion is never a saved rate: it is saved only when the owner confirms
// it (taxRateToSave / resolveItemTax). Rates still come only from the shop's item table (CLAUDE.md rule 5, L5).
import snapshotJson from "./cbicSnapshot.json";

export interface SnapshotRow {
  hsn: string;
  description: string;
  condition: string | null;
  keywords: string[];
  schedule: string;
  igstPercent: number;
  cgstPercent: number;
  sgstPercent: number;
  cessPercent: number | null;
  sourceId: string;
  readOn: string;
  verifiedOn: string;
}
export interface Snapshot {
  schemaVersion: number;
  readOn: string;
  verifiedOn: string;
  basis: string;
  sources: Record<string, { title: string; url: string; note?: string }>;
  rows: SnapshotRow[];
  missing: { item: string; reason: string }[];
  notes: string[];
}

export interface TaxSuggestion {
  hsn: string;
  description: string;
  condition: string | null;
  gstPercent: number;      // total GST rate for the item (IGST-equivalent); the bill splits it into CGST and SGST
  cgstPercent: number;
  sgstPercent: number;
  sourceTitle: string;
  sourceUrl: string;
  readOn: string;
  verifiedOn: string;
  matchedBy: "hsn" | "name";
}

export const CBIC_SNAPSHOT: Snapshot = snapshotJson as Snapshot;

const digits = (s: string): string => s.replace(/\D/g, "");

function toSuggestion(row: SnapshotRow, snap: Snapshot, matchedBy: "hsn" | "name"): TaxSuggestion {
  const src = snap.sources[row.sourceId];
  return {
    hsn: row.hsn, description: row.description, condition: row.condition,
    gstPercent: row.igstPercent, cgstPercent: row.cgstPercent, sgstPercent: row.sgstPercent,
    sourceTitle: src?.title ?? row.sourceId, sourceUrl: src?.url ?? "", readOn: row.readOn, verifiedOn: row.verifiedOn,
    matchedBy,
  };
}

/**
 * Suggests a rate for an item. HSN first: the longest snapshot heading that is a prefix of the item's HSN.
 * Then a name match on whole words (longest keyword wins). Returns null when neither matches: the item stays "tax not set".
 */
export function suggestTaxRate(
  item: { name: string; hsn?: string | null },
  snap: Snapshot = CBIC_SNAPSHOT,
): TaxSuggestion | null {
  const itemHsn = digits(item.hsn ?? "");
  if (itemHsn.length >= 4) {
    let best: SnapshotRow | null = null;
    for (const row of snap.rows) {
      const code = digits(row.hsn);
      if (itemHsn.startsWith(code) && (best === null || code.length > digits(best.hsn).length)) best = row;
    }
    if (best) return toSuggestion(best, snap, "hsn");
  }
  const name = item.name.toLowerCase().replace(/\s+/g, " ").trim();
  if (name === "") return null;
  let best: { row: SnapshotRow; len: number } | null = null;
  for (const row of snap.rows) {
    for (const kw of row.keywords) {
      const k = kw.toLowerCase();
      const re = new RegExp(`(^|[^a-z])${k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^a-z])`);
      if (re.test(name) && (best === null || k.length > best.len)) best = { row, len: k.length };
    }
  }
  return best ? toSuggestion(best.row, snap, "name") : null;
}

/**
 * The one place a suggested rate can become a saved rate. A typed rate is the owner's own entry and wins.
 * A suggestion is used only when the owner has ticked the confirm box for it. Otherwise the rate is null ("tax not set").
 */
export function taxRateToSave(input: {
  typedRate: number | null;
  suggestion: TaxSuggestion | null;
  ownerConfirmed: boolean;
}): number | null {
  if (input.typedRate !== null) return input.typedRate;
  if (input.ownerConfirmed && input.suggestion) return input.suggestion.gstPercent;
  return null;
}

/** Full item-table result for a setup or edit row. The HSN is taken from the suggestion only when it was confirmed and used. */
export function resolveItemTax(input: {
  typedRate: number | null;
  typedHsn: string | null;
  suggestion: TaxSuggestion | null;
  ownerConfirmed: boolean;
}): { taxRatePercent: number | null; hsn: string | null; source: "typed" | "confirmed-suggestion" | "not-set" } {
  const typedHsn = input.typedHsn && input.typedHsn.trim() !== "" ? input.typedHsn.trim() : null;
  if (input.typedRate !== null) return { taxRatePercent: input.typedRate, hsn: typedHsn, source: "typed" };
  if (input.ownerConfirmed && input.suggestion) {
    return { taxRatePercent: input.suggestion.gstPercent, hsn: typedHsn ?? input.suggestion.hsn, source: "confirmed-suggestion" };
  }
  return { taxRatePercent: null, hsn: typedHsn, source: "not-set" };
}
