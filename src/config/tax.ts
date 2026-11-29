// K02 §5. Tax thresholds are configuration, never constants in code (CLAUDE.md rule 5).
// Every value carries its source and the date it was verified. `verifiedOn: null` means NOT verified yet.
// A chartered accountant fills these in before the pilot (gate G1). The release gate refuses nulls.

export interface ConfigValue {
  value: number;           // rupees, integer
  source: string;          // where the number comes from
  verifiedOn: string | null; // YYYY-MM-DD, set by the human who checked the source
}

export const TAX_CONFIG = {
  /** Turnover above which GST registration is compulsory for goods, in most states. */
  registrationThresholdGoodsRupees: {
    value: 4000000,
    source: "GST registration threshold, goods, most states (to verify against the current CBIC notification)",
    verifiedOn: null,
  },
  /** Lower threshold for the special-category states. */
  registrationThresholdGoodsSpecialRupees: {
    value: 2000000,
    source: "GST registration threshold, goods, special-category states (to verify)",
    verifiedOn: null,
  },
  /** Turnover limit for the composition scheme for traders. */
  compositionTraderLimitRupees: {
    value: 15000000,
    source: "Composition scheme turnover limit for traders (to verify against the current notification)",
    verifiedOn: null,
  },
} satisfies Record<string, ConfigValue>;

/** Parses a strict YYYY-MM-DD calendar date to UTC midnight ms, or null if invalid. */
export function parseIsoDate(dateStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ms = Date.UTC(year, month - 1, day);
  const d = new Date(ms);
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return ms;
}

/**
 * True only when every value has a valid YYYY-MM-DD `verifiedOn` date (G1).
 * When `asOf` (YYYY-MM-DD) is passed, also enforces `verifiedOn` is not in the future
 * and is within `maxAgeDays` (default 180, K13 §1).
 */
export function taxConfigVerified(
  config: Record<string, ConfigValue> = TAX_CONFIG,
  opts: { asOf?: string; maxAgeDays?: number } = {},
): boolean {
  const asOfMs = opts.asOf !== undefined ? parseIsoDate(opts.asOf) : null;
  if (opts.asOf !== undefined && asOfMs === null) return false;
  const maxAgeMs = (opts.maxAgeDays ?? 180) * 86_400_000;

  return Object.values(config).every((v) => {
    if (v.verifiedOn === null) return false;
    const ms = parseIsoDate(v.verifiedOn);
    if (ms === null) return false;
    if (asOfMs !== null) {
      const age = asOfMs - ms;
      if (age < 0 || age > maxAgeMs) return false;
    }
    return true;
  });
}
