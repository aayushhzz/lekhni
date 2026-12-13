// Voice navigation entry point (K25 §3). The command table and matchers live in src/voice/commands.ts.
import { matchVoiceCommand, type VoiceAction, type VoiceCustomerRef } from "../voice/commands";

export type { VoiceAction, VoiceCustomerRef, VoiceView } from "../voice/commands";

/**
 * Parses explicit voice navigation and app-control commands in Hindi, Hinglish, and English.
 * Returns `null` for sales, payments, balance/total queries, confirmations, and open-ended questions.
 */
export function parseVoiceControl(
  text: string,
  customers: readonly VoiceCustomerRef[],
): VoiceAction | null {
  return matchVoiceCommand(text, customers)?.action ?? null;
}
