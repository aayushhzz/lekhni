// K19 §3, §2a. Briefing thresholds are the shop's own policy, not legal figures (CLAUDE.md rule 5 applies to
// tax only). `verifiedOn: null` means no human has reviewed these defaults yet; the shop may change them.
export interface BriefingValue {
  value: number;
  source: string;
  verifiedOn: string | null;
}

const POLICY = "default shop policy, not a legal figure; not reviewed yet";

export const BRIEFING_CONFIG = {
  overdueAfterDays: { value: 30, source: `overdue after N days (${POLICY})`, verifiedOn: null },
  collectionsWindowDays: { value: 7, source: `collections look-back window (${POLICY})`, verifiedOn: null },
  collectionsOkPercent: { value: 80, source: `collections ok at or above this % of credit given (${POLICY})`, verifiedOn: null },
  collectionsWatchPercent: { value: 50, source: `collections watch at or above this % (${POLICY})`, verifiedOn: null },
  overdueShareWatchPercent: { value: 20, source: `overdue share watch above this % of outstanding (${POLICY})`, verifiedOn: null },
  overdueShareActPercent: { value: 40, source: `overdue share act above this % of outstanding (${POLICY})`, verifiedOn: null },
  topShareWatchPercent: { value: 30, source: `top customer watch above this % of outstanding (${POLICY})`, verifiedOn: null },
  topShareActPercent: { value: 50, source: `top customer act above this % of outstanding (${POLICY})`, verifiedOn: null },
} satisfies Record<string, BriefingValue>;

export type BriefingConfig = Record<keyof typeof BRIEFING_CONFIG, BriefingValue>;
