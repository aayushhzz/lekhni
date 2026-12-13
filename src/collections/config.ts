// K21 §2–§5. Collections policy is the shop's own choice, not a legal figure. `verifiedOn: null` means no human
// has reviewed these defaults yet; the shop may change them.
import type { BriefingValue } from "../briefing/config";

const POLICY = "default shop policy, not a legal figure; not reviewed yet";

export const COLLECTIONS_CONFIG = {
  minGapDays: { value: 7, source: `days between reminders to one customer (${POLICY})`, verifiedOn: null },
  minPaise: { value: 5000, source: `smallest balance worth a reminder, Rs 50 (${POLICY})`, verifiedOn: null },
  followUpDays: { value: 5, source: `days after sharing before no_response (${POLICY})`, verifiedOn: null },
  maxPerMonth: { value: 3, source: `reminders shared per customer in 30 days (${POLICY})`, verifiedOn: null },
  dailyCap: { value: 10, source: `reminders queued per day (${POLICY})`, verifiedOn: null },
  maxLevel: { value: 3, source: `top tone level (${POLICY})`, verifiedOn: null },
} satisfies Record<string, BriefingValue>;

export type CollectionsConfig = Record<keyof typeof COLLECTIONS_CONFIG, BriefingValue>;
