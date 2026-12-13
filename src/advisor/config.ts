// K23 §2–§7. Advisor limits as the K23 spec gives them. Every one is a shop-facing default, not a legal figure, and
// `verifiedOn: null` means no human has reviewed it yet. Money thresholds come from K19/K21/K22 config, not from here.
import type { BriefingValue } from "../briefing/config";

const SPEC = "K23 spec default; not reviewed yet";

export const ADVISOR_CONFIG = {
  maxFacts: { value: 40, source: `facts in the context pack, the rest counted (${SPEC})`, verifiedOn: null },
  maxShown: { value: 3, source: `suggestions shown at once, the rest counted (${SPEC})`, verifiedOn: null },
  dismissStreak: { value: 3, source: `dismissals in a row that move a type or subject down (${SPEC})`, verifiedOn: null },
  timeoutMs: { value: 12000, source: `model timeout for one advice call (${SPEC})`, verifiedOn: null },
} satisfies Record<string, BriefingValue>;

export type AdvisorConfig = Record<keyof typeof ADVISOR_CONFIG, BriefingValue>;
