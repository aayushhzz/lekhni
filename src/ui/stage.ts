// K26 §1–§2. Pure rules for the single-canvas voice stage: which orb phase to show, how many ghost chips, and the browse tabs.
// No DOM, no clock. app.ts reads the page flags and passes them in.

export type OrbPhase = "off" | "listening" | "understanding" | "speaking" | "error";

export interface OrbInput {
  listening: boolean;
  speaking: boolean;
  ttsLoading: boolean;
  aiThinking: boolean;
  /** Latest error notice text, or "" when there is none. */
  errorText: string;
}

/**
 * Maps the page's voice flags to the orb phase (K26 §1). Error wins, then speech, then understanding, then listening.
 * Shows what the page is doing, not the K24 session machine: the app does not drive that machine yet (see report).
 */
export function orbPhase(i: OrbInput): OrbPhase {
  if (i.errorText !== "") return "error";
  if (i.speaking || i.ttsLoading) return "speaking";
  if (i.aiThinking) return "understanding";
  if (i.listening) return "listening";
  return "off";
}

/** K26 §1: at most three ghost chips, and none while listening, speaking or a read-back is waiting. */
export const MAX_GHOST_CHIPS = 3;

export function ghostChipCount(total: number, hidden: boolean): number {
  if (hidden) return 0;
  return Math.min(Math.max(total, 0), MAX_GHOST_CHIPS);
}

/** K26 §1: the quiet browse strip. Order is fixed; the view names are the router's. */
export const BROWSE_TABS = ["khata", "bills", "today"] as const;
export type BrowseTab = (typeof BROWSE_TABS)[number];

/** The strip tab a view belongs to. A customer belongs to Khata and a bill to Bills; other views show no tab. */
export function activeBrowseTab(view: string): BrowseTab | null {
  if (view === "khata" || view === "customer") return "khata";
  if (view === "bills" || view === "bill") return "bills";
  if (view === "today") return "today";
  return null;
}
