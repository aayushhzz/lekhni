// The global agent bar's command path (K08 + K14). Pure: no DOM, no clock, no screen. The bar runs the same
// engine turn whatever page is open, so the screen is an input only to the explicit navigation words, never to money.
import { handle, handleCommand } from "../engine/engine";
import type { Ctx, Outcome, Session } from "../engine/types";
import type { Command } from "../parser/types";
import { parseVoiceControl, type VoiceAction } from "../ai/voiceNav";
import { aiProposal, parserOwns, parserProposal, type AiInterpreter } from "../intent/interpret";
import { ACTION_INTENT } from "../intent/types";

export interface BarState {
  session: Session;
  /** The page the shopkeeper is on. Read only to report it back; money commands never change it. */
  view: string;
}

export interface BarResult {
  /** "turn": the engine ran. "nav": an explicit navigation word ("khata kholo"). "empty": nothing typed. */
  kind: "turn" | "nav" | "empty";
  session: Session;
  view: string;
  reply: string;
  outcome: Outcome | null;
  /** The parsed intent, so the page can route an open question to the assistant. Null for nav and empty. */
  intent: Command["intent"] | null;
  nav: VoiceAction | null;
  /** True only for explicit navigation words. A bar command that saves, asks or answers never navigates. */
  navigates: boolean;
}

const NAVIGATING: ReadonlySet<VoiceAction["type"]> = new Set(["navigate", "open_customer", "go_back"]);

/** One command from the bar, on any page. Voice navigation words are checked first, only when no confirmation is pending. */
export function runBarCommand(state: BarState, text: string, ctx: Ctx): BarResult {
  const clean = text.trim();
  if (clean === "") {
    return { kind: "empty", session: state.session, view: state.view, reply: "", outcome: null, intent: null, nav: null, navigates: false };
  }
  if (!state.session.pending) {
    // Intent gate (deterministic path): app-control and screen words, then query synonyms. Any unchecked proposal is ignored.
    const p = parserProposal(clean, state.session.customers);
    if (p?.voice) {
      return {
        kind: "nav", session: state.session, view: state.view, reply: "", outcome: null, intent: null,
        nav: p.voice, navigates: NAVIGATING.has(p.voice.type),
      };
    }
    if (p?.command) {
      const turn = handleCommand(state.session, p.command, clean, ctx);
      return {
        kind: "turn", session: turn.session, view: state.view, reply: turn.reply, outcome: turn.outcome, intent: turn.intent,
        nav: null, navigates: false,
      };
    }
  }
  const turn = handle(state.session, clean, ctx);
  return {
    kind: "turn", session: turn.session, view: state.view, reply: turn.reply, outcome: turn.outcome, intent: turn.intent,
    nav: null, navigates: false,
  };
}

/**
 * The bar with the local model in the loop. The model is asked only for utterances the K04 parser does not own
 * (money, clarify and answers stay with the parser and engine), and never while a confirmation is pending.
 * A model answer is used only for navigation or a read-only query that passes the gate. Anything else falls back
 * to the synchronous path, so a failed or refused model answer changes nothing.
 */
export async function runBarCommandAsync(state: BarState, text: string, ctx: Ctx, ai: AiInterpreter | null): Promise<BarResult> {
  const clean = text.trim();
  if (clean === "" || ai === null || state.session.pending || parserOwns(clean)) {
    return runBarCommand(state, text, ctx);
  }
  if (parseVoiceControl(clean, state.session.customers)) return runBarCommand(state, text, ctx);

  const p = await aiProposal(clean, ai);
  if (p?.action === "navigate" && p.view) {
    return {
      kind: "nav", session: state.session, view: state.view, reply: "", outcome: null, intent: null,
      nav: { type: "navigate", view: p.view }, navigates: true,
    };
  }
  if (p && (p.action === "query_daily_total" || p.action === "query_owed_list")) {
    const turn = handleCommand(state.session, { intent: ACTION_INTENT[p.action]! } as Command, clean, ctx);
    return {
      kind: "turn", session: turn.session, view: state.view, reply: turn.reply, outcome: turn.outcome, intent: turn.intent,
      nav: null, navigates: false,
    };
  }
  return runBarCommand(state, text, ctx);
}

/** Ctrl/Cmd+K anywhere, or "/" when the shopkeeper is not already typing in a field, focuses the bar. */
export function isBarShortcut(key: string, ctrlOrMeta: boolean, inEditable: boolean): boolean {
  if (ctrlOrMeta) return key.toLowerCase() === "k";
  return key === "/" && !inEditable;
}
