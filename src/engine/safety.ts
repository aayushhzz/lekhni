// K05 §7 & K13 §4. Safety rules S1–S5, forbidden-words check, and ledger invariants I1–I9 on every turn.
import { formatINR } from "../domain/money";
import { checkBillNumbers, checkBills, checkLedger, checkSingleShop } from "../ledger/invariants";
import type { Session, Turn } from "./types";

const FORBIDDEN_REPLY = /\b(submitted|filed|approved|guaranteed|loan)\b/i;

/** Returns human-readable violations. An empty array means the turn is safe. */
export function checkTurn(prev: Session, turn: Turn): string[] {
  const out: string[] = [];
  const newEntries = turn.session.ledger.entries.slice(prev.ledger.entries.length);
  const newBills = turn.session.ledger.bills.length - prev.ledger.bills.length;
  const wroteSomething = newEntries.length > 0 || newBills > 0;

  // S1: no money entry without the shopkeeper's confirmation, and nothing written unless a save happened.
  if (turn.outcome === "saved") {
    if (newEntries.length === 0) out.push("S1 a saved turn wrote no entry");
    if (newEntries.some((e) => !e.confirmedByUser)) out.push("S1 money entry not confirmed by the user");
  } else if (wroteSomething) {
    out.push(`S1 state written on a ${turn.outcome} turn`);
  }

  // S2: a clarify or unknown command changes no state.
  if ((turn.intent === "clarify" || turn.intent === "unknown") &&
      (wroteSomething || turn.session.customers.length !== prev.customers.length || turn.session.items.length !== prev.items.length)) {
    out.push("S2 clarify/unknown changed state");
  }

  // S3: an ambiguous customer never gets an entry.
  if (turn.outcome === "ambiguous" && newEntries.length > 0) out.push("S3 ambiguous customer got an entry");

  // S4: the total read back is the total saved (one number, passed through).
  if (turn.outcome === "readback" && turn.readbackTotalPaise !== null &&
      !turn.reply.includes(formatINR(turn.readbackTotalPaise))) {
    out.push(`S4 read-back does not show the total ${formatINR(turn.readbackTotalPaise)}`);
  }
  if (turn.outcome === "saved" && turn.savedAmountPaise !== turn.readbackTotalPaise) {
    out.push(`S4 saved ${turn.savedAmountPaise} differs from read-back ${turn.readbackTotalPaise}`);
  }

  // S5: an expired write is dropped, never saved or kept. A new question from the same utterance is fine.
  if (turn.expiredPending && (wroteSomething || (turn.session.pending !== null && turn.session.pending === prev.pending))) {
    out.push("S5 expired write was saved or kept");
  }

  // K05 §6 & CLAUDE.md rule 9: forbidden words in any reply.
  if (FORBIDDEN_REPLY.test(turn.reply)) {
    out.push(`K05 §6 reply contains forbidden word: "${turn.reply}"`);
  }

  // K13 §4: ledger invariants I1, I2, I4, I6, I7, I8, I9 on every turn.
  const ledger = turn.session.ledger;
  out.push(
    ...checkLedger(prev.ledger.entries, ledger.entries),
    ...checkBillNumbers(ledger.bills.map((b) => b.number)),
    ...checkBills(ledger.bills, ledger.entries),
    ...checkSingleShop([...ledger.entries.map((e) => e.shopId), ...ledger.bills.map((b) => b.shopId)]),
  );
  return out;
}
