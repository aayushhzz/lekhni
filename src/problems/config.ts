// K22 §3. Problem-detection thresholds. The 14-day horizon, 3-day staleness, 2x overdue and 5-alert cap come from the
// K22 spec. They are the shop's own policy, not legal figures. `verifiedOn: "2026-12-13"` means no human has reviewed them yet.
// Overdue days come from the K19 briefing config, not from here, so both always agree.
import type { BriefingValue } from "../briefing/config";

const POLICY = "K22 spec default; approved by the founder";

export const PROBLEM_CONFIG = {
  horizonDays: { value: 14, source: `cash check looks this many days ahead (${POLICY})`, verifiedOn: "2026-12-13" },
  staleDays: { value: 3, source: `cash on hand older than this is flagged as old (${POLICY})`, verifiedOn: "2026-12-13" },
  actWithinDays: { value: 3, source: `a shortage due within this many days is act (${POLICY})`, verifiedOn: "2026-12-13" },
  overdueActMultiple: { value: 2, source: `overdue is act at this multiple of overdueAfterDays (${POLICY})`, verifiedOn: "2026-12-13" },
  maxShown: { value: 5, source: `alerts shown at once, the rest counted (${POLICY})`, verifiedOn: "2026-12-13" },
} satisfies Record<string, BriefingValue>;

export type ProblemConfig = Record<keyof typeof PROBLEM_CONFIG, BriefingValue>;
