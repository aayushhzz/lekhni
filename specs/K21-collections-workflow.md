# K21 — Collections workflow (reminders the shopkeeper approves)

**Goal:** turn overdue khata into a short, daily, ready-to-send list of polite reminders, and track what happened to each. The app prepares and tracks. **The shopkeeper approves every message, and the message leaves through the phone's own share or SMS link.** Nothing is sent by the app on its own.
**Depends on:** K03, K07 (share, UPI link), K10 (roles), K11 (consent), K15 (WhatsApp share links), K19 (overdue). **Budget:** 4 h.

## 1. "Autonomous" means this, and no more
- **A1:** the app finds who to remind, picks a tone, drafts the text and the UPI request, and queues it. That runs without a prompt.
- **A2:** no reminder is sent without a tap by an owner or counter member. No server-side sending, no WhatsApp Business API in MVP; the share-link path of K15 §A is used (DECISIONS §8).
- **A3:** the app never writes a payment. A promise or "paid" claim is a note on the reminder. A payment is a normal K05 write with read-back and yes (L3). Sending a reminder never changes a balance.
- **A4:** no auto-escalation to a third party, no threats, no shaming text, no public posting.

## 2. Who is eligible
A customer is queued when **all** hold:
- balance > 0 and overdue by K19 §3;
- a phone number on record **with consent** (L8). No consent → listed under "Phone nahi hai" with a prompt to ask for it, never queued;
- not snoozed, not on "do not remind", and not reminded within `minGapDays` (config, default 7);
- amount at or above `minPaise` (config, default ₹50).
`minGapDays` and `minPaise` are shop policy in config with `verifiedOn`, not law.

## 3. Reminder state machine
```
queued → approved → shared → (promised | paid_claimed | no_response) → closed
queued → skipped | snoozed(until) | do_not_remind
```
- Pure reducer `next(state, event, now)`. Illegal transitions throw and change nothing. Every transition appends an event; events are never edited or deleted (L2 style).
- `shared` means the share sheet was opened, not that the customer received it. The UI says "bheja gaya (share kiya)", never "delivered" or "submitted".
- `paid_claimed` closes only when a real payment entry appears on the ledger for that customer after the reminder, or the owner closes it manually with a reason. It is not proof of payment.
- `no_response` is set after `followUpDays` (default 5) from `shared`, and re-enters the queue per §2 gap rules.
- Per customer: at most 1 open reminder, at most `maxPerMonth` (default 3) shared.
- Build notes (K21 build): `do_not_remind` is reachable from any open state, because a customer may say stop after a reminder was shared (§6). `no_response` is followed by `closed` (reason `no_response`), and the customer's next reminder is one level up, on the gap rules. Approved reminders are dropped and closed (`paid_before_share`, `consent_or_customer_removed`) when the balance is zero or consent is gone at share time. Sharing uses the K17 text share path (`src/share/textShare.ts`), not a new one. Also built (K21 finish): the briefing card (`src/ui/collectionsCard.ts`: "N logon ko yaad dilana hai", "Taiyaar karein" then "Bhejo" as two owner taps, the "Phone nahi hai" list); the weekly line (§7, `src/collections/report.ts`); and the automatic close of `paid_claimed` on a later live payment, reason `payment_recorded` (`src/collections/autoClose.ts`), run when the home screen renders. `sweepNoResponse` is still not wired to the screen.

## 4. Tone ladder (fixed templates, no free generation of amounts)
- Level 1 friendly, level 2 plain, level 3 firm but polite. Level goes up one step per `no_response`, capped at 3.
- Templates live in `src/collections/templates.ts` keyed by language and level. A test checks every key exists in `en`, `hinglish`, `hi`.
- The amount, shop name, customer name and UPI link are filled in by code from the ledger. A model may rephrase only if every number, name and link survives byte-for-byte; otherwise the template is used.
- **T1:** text never contains "loan", "legal", "court", "police", "penalty", "interest" or any threat. A test scans all templates and any model output.
- **T2:** forbidden words (K05 §6) apply.
- **T3:** the amount in the text equals the ledger balance at drafting time, as integer paise formatted once. If the balance changes before sharing, the draft is rebuilt and the owner sees the new number.
- **T4:** the text states no GST or government status (rule 9).
- A part-payment link: `amountPaise` in the UPI link equals the stated amount. Link format is per K07 §UPI. No UPI ID on file → text without a link, never a made-up one.

## 5. Daily run
- `planCollections(state, customers, reminders, config, now) → Plan` is pure. No clock, no fetch. Same input, same output.
- Plan is ordered by balance, largest first, capped at `dailyCap` (default 10) so the shopkeeper is not flooded. The rest are counted ("aur 4 baaki").
- Runs once per date when the briefing opens (K19 §6). K19 shows "N logon ko yaad dilana hai".
- Idempotent: running twice on one date creates no duplicates.

## 6. Privacy and roles
- Phone numbers and names are never logged (rule 7). Reminder events store customer ids only.
- Only roles allowed `customer.write` (K10) can approve or share. A viewer sees the list.
- A customer who says stop → `do_not_remind`, permanent until the owner clears it, and it is checked in the same pure function as eligibility.
- Withdrawal of consent for a phone number removes the customer from the queue immediately.

## 7. Reporting
- Weekly line in the briefing: reminders shared, amount of payments recorded within 7 days of a reminder. Counts only, no claim of cause ("is hafte 6 yaad dilaye, ₹4,200 jama hua", never "recovered because of").

## 8. Checks
- Eligibility table test: each rule on its own flips the result (no consent, snoozed, gap, below minimum, not overdue, negative balance).
- State machine test: every legal transition, every illegal pair throws and leaves state unchanged.
- Idempotence test: `planCollections` twice on one date, equal output.
- Property test: for random ledgers, no queued customer lacks consent, and a plan never contains a customer with balance ≤ 0.
- No-write test: ledger deep-equal before and after planning, approving and sharing (A3).
- Template tests: all keys in all languages, no threat or forbidden words, amount equals balance in paise.
- Rebuild test: payment lands after drafting → draft amount updates, and a fully paid customer's reminder is dropped.
- Share test (fake env, K07): the share call fires only after the approve event.
- `npm run eval`: scenarios in `evals/scenarios/collections/`; paste the `EVAL x/y` line.
