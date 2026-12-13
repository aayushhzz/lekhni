# K30 — Voice entry for cash on hand, payables and promised payments

**Goal:** the three typed forms in the Cash-Shortage Radar (`Update Cash`, `+ Payable`, and the promise date on a reminder) can be filled by voice from the agent sheet (the floating Lekhni circle). Each spoken entry is read back in the structured reply card, spoken aloud, and written only after the owner says "haan". Typing stays as a fallback.
**Depends on:** K22 (commitments and radar), K21 (reminders and promise events), K24 (voice session), K25 (registry), K29 (intelligence pulse), K30 is a UI-layer spec, so the ledger is not touched. **Budget:** 3 h.

## 1. Why these three, and not more
They are the three remaining typed forms in the voice-first flow. Each one changes the shortfall math on the radar, so a wrong number is costly. Nothing else on the list needs a new write path.

## 2. Voice shapes (deterministic, no model)
A voice phrase is matched to one intent in this order. If nothing matches, the agent says so and asks what was meant (L4).

| Intent | Example (Hinglish) | Needs | Writes to |
|---|---|---|---|
| `cash.set` | "cash paanch hazaar hai" / "cash 5000 rakha" | an explicit word "cash" plus one amount | `saved.cashOnHand = {paise, asOf}` |
| `payable.add` | "Havells ka bill 12000 bees tarikh tak" | label, amount, due date | `commitments` event log (`addCommitment`) |
| `promise.record` | "Sharma ji 20 tarikh ko denge" | a customer name that matches one client, a date | `reminders` promise event (`recordReminderEvent`) |

Rules:
- The amount comes from the existing number parser (`src/parser`). Money is integer paise (L1). A spoken amount never reaches storage as a string.
- Dates: "aaj", "kal", a day number ("20 tarikh"), or `YYYY-MM-DD`. A day number is the next future date in IST. The `now` value is passed in, never read from the clock.
- `payable.add` needs a due date. Without one the agent asks, it does not default to today.
- `promise.record` needs one client, matched exactly or uniquely by name (same rule as `matchRemindPhrase`). Two matches or zero matches → clarify. A client with no open reminder → offer "Pehle 'Sharma ji ko yaad dilao'".
- Any intent word in an ambiguous sentence (for example "cash" inside a customer name) goes to the existing engine path, never to these intents.

## 3. Read-back and confirmation (C1, L3)
Every intent produces a **proposal**, shown as the structured reply card and spoken with `spokenReply`:
- Headline: the action in one line. Example: "Cash ₹5,000 rakhein?"
- Points: the amount in words (Hindi or Hinglish via `src/domain/numberWords.ts`), the date, and what changes ("Shortfall update hoga").
- The confirm buttons reuse the existing pending card: "haan" (yes) or "nahi" (no). Voice "haan" / "nahi" works the same way.

A proposal is not written until "haan". Silence, a new utterance, or closing the sheet discards it. A changed amount needs a new proposal, not an edit of the old one.

Amounts above ₹1 crore for `cash.set` need a second "haan" with the amount repeated in words. This is a guard against a mis-hearing, not a limit on the shop.

## 4. Permissions and logs (K10, K11)
- `cash.set` and `payable.add` are owner-only. A family member's voice gets "Yeh owner ke liye hai".
- `promise.record` is allowed for any signed-in member, since it only adds a promise event.
- Logs never contain labels, customer names or phone numbers (K11). Only the intent name, the outcome, and the paise value go to the log.

## 5. Architecture (pure first)
- `src/ui/voiceEntry.ts` (new). Pure: `proposeCashSet`, `proposePayableAdd` (wraps the existing `proposeCommitment`), `proposePromiseRecord`, plus `proposalCard(p, lang)` that returns the headline and points. No DOM, no `Date.now()`, no `fetch`.
- `src/ui/app.ts` only wires the confirm step. It calls the existing writers (`addCommitment`, `recordReminderEvent`) and sets `saved.cashOnHand` exactly as the typed form does today.
- The typed forms stay. They call the same writers.

## 6. Checks
- Unit tests (`src/ui/voiceEntry.test.ts`):
  - Each intent parses its example phrases, and every field is a typed value (integer paise, valid YYYY-MM-DD).
  - Missing due date, zero or two client matches, and a missing amount each return a clarify result, never a guess.
  - `proposalCard` reads the amount in words for Hindi and Hinglish, and escapes its text.
  - A day number resolves to the next future date for a fixed `now` passed in.
- Writer tests: nothing is written before confirm. A "nahi" or a new utterance leaves `saved` unchanged (a snapshot test over the JSON).
- Owner check: a non-owner gets the refusal, and nothing is written.
- Voice eval (`evals/scenarios/cashentry/cashentry.json`): at least 12 phrases across the three intents plus ambiguous ones, printing `EVAL x/y cash entry scenarios passed`.
- `npm test` and `npm run eval` pass. `npx tsc --noEmit` and `npm run build` pass.
- Preview: the sheet shows the proposal card, and the radar updates after "haan".

## 7. Out of scope
- Editing or deleting an entry by voice. Edits go through the typed form.
- Recurring payables, and any money movement. This spec never sends a payment or a WhatsApp message.
- Speech accuracy for Hindi numbers. This is measured in K06, not here.
