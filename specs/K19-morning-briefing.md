# K19 — Morning briefing

**Goal:** one short, spoken-and-written summary each morning: yesterday's numbers, who owes the most, who is overdue, what needs attention. Built only from the ledger. A model may rephrase it; it never computes it.
**Depends on:** K02, K03, K05 (replies), K06 (optional speech). **Budget:** 3 h. **Blocks:** K21, K23.

## 1. Pure function
`buildBriefing(state: LedgerState, customers, items, now: string, tz: "Asia/Kolkata", config) → Briefing`
- No `Date.now()`, no `fetch`, no model call. `now` is passed in. Same input gives the same output (deep-equal).
- Everything in `Briefing` is integer paise or a count. No formatted strings; formatting happens in the reply layer (§5).

```
Briefing {
  date: "YYYY-MM-DD"            // the day being summarised (yesterday in IST)
  salesPaise, cashPaise, creditPaise, paymentsPaise   // for that day, net of reversals
  billCount, firstBillNumber|null, lastBillNumber|null
  totalOutstandingPaise         // sum of positive balances
  topOwed: {customerId, balancePaise}[]    // up to 5, largest first, ties by customerId
  overdue: {customerId, balancePaise, daysSincePayment}[]  // see §3
  advanceHeld: {customerId, balancePaise}[]  // negative balances (shop owes customer)
  attention: Flag[]             // see §4
  health: Health                // see §2a
  cashCollectedPaise            // cash sales + payments on that day (money that came in)
}
```

## 2. Day boundaries and sums
- **B1:** "yesterday" is the calendar day before `now` in IST, not a rolling 24 h. A test crosses midnight IST with a UTC `now` that is still the previous UTC day.
- **B2:** an entry belongs to the day of its `createdAt` in IST.
- **B3:** a reversal counts on the day it was **written**, and reduces that day's totals. It does not rewrite the original day. (Ledger is append-only, L2.)
- **B4:** `salesPaise = cashPaise + creditPaise`. Payments are not sales.
- **B5:** cancelled bills still count as their entry says; the briefing never edits history.
- **B6:** `totalOutstandingPaise` equals the sum of `balance()` (K03) over customers with a balance > 0. A property test checks this on random ledgers.

## 2a. Business health (no invented score)
- `health` is a list of named signals, each `ok | watch | act`, from fixed rules with thresholds in config (`verifiedOn`): `collections` (payments vs. credit given over the last 7 days), `dues_age` (share of outstanding that is overdue), `concentration` (share of outstanding held by the top customer).
- There is no single 0–100 score. The dashboard shows the signals and the number behind each. A test fails if a signal has no number.
- "Cash" on the dashboard is **cash collected** (from the ledger), not cash in hand. The app does not track cash in hand or bank balance, and the UI never calls it that.

## 3. Overdue
- Threshold lives in config: `overdueAfterDays` (default 30) with `verifiedOn`; it is the shop's own policy, not a legal figure.
- A customer is overdue when balance > 0 and days since their **last payment** (or since the first credit sale, if they never paid) ≥ threshold.
- `daysSincePayment` is whole IST days. A balance of 0 or less is never overdue.
- Sorted by balance, largest first.

## 4. Attention flags (each is a rule with a test, not a model opinion)
- `unconfirmed_pending`: a pending write older than 10 minutes was dropped yesterday (K05 S5).
- `tax_not_set`: N items sold yesterday had no tax rate (L5). Count only, never a guessed rate.
- `bill_gap`: never expected. If bill numbers for the FY have a gap, flag it loudly (L6 check).
- `sync_backlog`: outbox entries older than 24 h (K09).
- A flag has a `code` and a `count`. No flag is generated when the count is 0.

## 5. Replies and speech
- Text comes from `src/engine/replies.ts` keyed by language (K05 §6). A test checks every key exists in `en`, `hinglish`, `hi`.
- Max 6 lines. Order: yesterday's sales, collections, total outstanding, top 3 owed, overdue count, flags.
- If there was no activity: "Kal koi entry nahi hui" and still show outstanding.
- Amounts: ₹ with Indian grouping (K05 §4). Customer names are in the text for the shopkeeper's own screen only. Names and phones never reach logs (CLAUDE.md rule 7).
- Forbidden words (K05 §6) are checked by the same sanitiser as other replies.
- Speech is optional (L7): the briefing shows as text first; "sunao" plays it through TTS if available.

## 6. Delivery
- Shown on first app open of the day after 05:00 IST, once per date (`lastBriefingDate` stored on the shop). Opening again shows it under "Aaj ka hisaab" and does not auto-play.
- No push or WhatsApp delivery in MVP.
- Optional model rephrase is a separate step: it receives the finished `Briefing` text, must preserve every number, and falls back to the deterministic text if any number differs, the model is down, or the host is not localhost (DECISIONS §10).

## 7. Checks
- Unit tests: B1–B6 with fixed `now`, midnight crossing, reversal on a later day, empty day, one customer with a negative balance.
- Property test (K13): for random ledgers, `totalOutstandingPaise` equals the sum of balances, and `salesPaise = cashPaise + creditPaise`.
- Determinism test: two calls with the same input are deep-equal; a source grep finds no `Date.now` or `fetch` in the module.
- Overdue test: boundary at exactly `overdueAfterDays` (overdue) and one day less (not).
- Replies test: all keys in all three languages; no forbidden word; max 6 lines.
- Rephrase guard test: a model reply with a changed number is rejected and the deterministic text is used.

## 8. Implementation status
- Built: the pure `buildBriefing` and `renderBriefing`, the `guardRephrase` guard, the briefing config (`src/briefing/`), and the reply keys in `src/engine/replies.ts`. Every §7 Check has a test.
- §6 app delivery is built: first-open-of-day display under "Aaj ka hisaab" (`briefingDue`, `markBriefingShown` in `src/briefing/delivery.ts`), `lastBriefingDate` on the shop, and a tap-only "Sunao" button. Not built: the spoken "sunao" trigger, the push of `unconfirmed_pending` and `sync_backlog` extras (passed as empty), and the model rephrase call itself. `guardRephrase` is ready for it.
- Briefing thresholds in `src/briefing/config.ts` are unreviewed defaults (`verifiedOn: null`), not legal figures.
