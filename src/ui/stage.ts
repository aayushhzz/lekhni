// K26 §1–§2. Pure rules for the single-canvas voice stage: which orb phase to show, how many ghost chips, and the browse tabs.
// No DOM, no clock. app.ts passes in the K24 session phase.
import type { VoiceSessionPhase } from "../voice/session";

export type OrbPhase = "off" | "listening" | "understanding" | "speaking" | "error";

/**
 * Maps the K24 session phase to the orb (K26 §1). The machine decides the phase; this only picks what to show.
 * Starting shows listening, since the mic is opening; paused (typing) keeps the mic on, so it also shows listening.
 */
export function orbPhase(phase: VoiceSessionPhase): OrbPhase {
  switch (phase) {
    case "off":
      return "off";
    case "starting":
    case "listening":
    case "hearing":
    case "paused":
      return "listening";
    case "understanding":
    case "asking":
    case "acting":
      return "understanding";
    case "speaking":
      return "speaking";
    case "error":
      return "error";
  }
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
