# K17 — Polish and revamp: rough edges found in the current app

**Goal:** remove the places where the app is awkward, silent or inconsistent, so that the WhatsApp (K15) and contact (K16) features land on a solid base. This spec changes behaviour only where listed. L1–L8 and hard rules stay untouched.
**Depends on:** K08, K14, K15, K16. **Budget:** 6 h, split into items that each ship alone.
**Evidence:** found by reading `src/ui/app.ts` (1,788 lines) and the specs on 13 Dec 2026. Items marked *(confirm)* were seen in code but not yet reproduced in the browser pane; reproduce first, then fix.

Each item: **Problem → Change → Check.** Priority P1 = before pilot, P2 = after.

## 1. Sharing and messaging (P1)
**1.1 Two share paths.** `src/share/share.ts` is a tested PDF/file share with fallbacks, but `app.ts` `shareBill(text)` calls `navigator.share`/clipboard directly and ends in `catch { /* ok */ }`. Failures are silent and the PDF path is not used from the bill view.
→ Route all sharing through `src/share/*` and the `Messenger` interface (K15 §2). Remove the silent catch: cancel is quiet, any other failure shows one plain line and keeps the copy-text fallback.
✔ Test: share failure shows a notice and offers copy; cancel shows nothing.

**1.2 No way to ask for money.** The khata shows who owes, but there is no one-tap reminder.
→ On customer detail and on the "who owes" list: "Yaad dilayein" (remind) builds a K15 `reminder` message with the UPI link. Manual only; the shop taps send.
✔ Test: reminder text has the balance from the ledger, never a cached number.

**1.3 No statement.** → "Hisaab bhejein" on customer detail sends a K15 `statement` (last 10 entries + balance).

## 2. Customers (P1)
**2.1 Thin customer record.** The UI customer is `{id, name, phoneLast4, lastVisit}`; there is no screen to add, edit, or remove a phone, and no consent capture in the UI even though `src/consent/consent.ts` exists.
→ Customer detail gets a "Phone" row: add/edit with the consent tick (K10 §4, K16 §3), and "Phone hataein". UI reads the K16 record.
✔ Test: saving a phone without the tick is blocked at the UI and in `savePhone`.

**2.2 Duplicate name feedback is confusing.** `addCustomer` with an existing name sets the notice to `"<name>: udhaar"`, which reads as a balance, not "already exists".
→ Show "Yeh naam pehle se hai" with a link to the existing customer, plus "Phir bhi naya banayein" (separate khata, explicit, per C3/C4).
✔ Test: duplicate add shows the existing-customer link; the second path creates a new customer only after the explicit tap.

**2.3 No rename or fix-up.** A mistyped name cannot be corrected (*confirm*).
→ Rename keeps the id, so the ledger is untouched, and adds the old name as an alias (K16 §5). A rename is a customer record change in the outbox, not a ledger entry.

**2.4 Khata list ordering and search.** → Sort by balance due (largest first) with a filter chip row: Sab / Baaki / Advance / Aaj. Search matches names and aliases and the last 4 digits. Empty search result offers "naya khata".

**2.5 Overdue visibility.** → Show "last payment: N din pehle" on each owing customer, computed from the ledger (no new stored field). No threshold language like "defaulter". Neutral wording only.

## 3. Errors, empty states and silent failures (P1)
**3.1 Silent catches.** Grep `catch {` in `src/ui` and `src/voice` and list each. Every one either (a) logs an event name (no personal data, K11 §4) and shows a one-line message, or (b) has a comment explaining why ignoring is safe.
✔ Check: a test or lint script fails on a bare empty `catch` without a `why` comment in `src/ui`.

**3.2 One notice component.** `ui.notice` is a single string reset by `render()`. → A small queue with a type (`info | warn | error`), auto-dismiss for info, sticky for error, and a screen-reader live region (K08 §5).

**3.3 Offline and sync state.** The user must always know whether entries are saved on this phone and synced. → One status chip in the header: "Phone par saved" / "Sync ho raha hai" / "Offline — N baaki" using `src/sync/status.ts`. Never says "backed up" until an ack exists.

**3.4 Empty states** for khata, bills, today, messages: one sentence and one primary button each (K14 §3 starter prompts for the home screen).

## 4. Voice and conversation edges (P1/P2)
**4.1 Pending-card actions (P1).** K14 §3 requires one-tap buttons for every pending state. Verify each state (`confirm`, `ask_credit`, `pick_customer`, `new_customer`, `new_item`, `ask_unit`, `ask_amount`) renders them in all three languages; add missing ones.
**4.2 Expiry (P1).** The 10-minute pending expiry (S5) must be visible: the card shows "samay khatam" and a "dobara bolein" button instead of vanishing.
**4.3 Barge-in (P2).** Tapping the mic stops spoken replies immediately (K14 §3). Test with the TTS fake.
**4.4 Wispr / paste capture (P2).** Document and test the idle-paste behaviour shipped in the latest commit (`readWisprAutoSend`): auto-send must never confirm a money write (L3), only submit the utterance for read-back. Add a test that an auto-sent utterance still stops at the read-back card.

## 5. Structure (P2, no behaviour change)
**5.1 `src/ui/app.ts` is 1,788 lines** mixing state, voice, rendering and sharing. Split along seams that already exist in the file: `views/` (home, khata, customer, bills, bill, today, setup, onboarding), `voice/` (listen, mic level, TTS), `actions/` (addCustomer, reverseMoneyEntry, cancelSavedBill, share). Move code without rewriting it; the existing UI tests must pass unchanged after each move.
**5.2 Escape everything.** All templates already use `esc()`; add a test that renders a customer named `<img onerror=…>` and asserts no raw tag in the HTML (a customer name now comes from imported contacts, K16, so this is untrusted input).

## 6. Bills and money display (P1)
**6.1 Bill view actions.** Bill view groups: Share (WhatsApp, PDF, copy), Payment link (UPI link/QR), Cancel (second-tap, written consequence, reason required, K07 §5).
**6.2 Cancelled and reversed entries** show a clear label and keep their numbers visible; the customer's running balance is shown after each entry so a shopkeeper can check it against a notebook.
**6.3 Amounts everywhere come from paise via `formatINR`**; a test greps `src/ui` for `toFixed(` and `parseFloat(` on money paths.

## 7. Onboarding handoff (P2, K14 §2)
After shop setup, first-run offers two one-tap steps in this order: "Contacts se customer jodein" (K16) and "Kirana starter pack". Skipping either never blocks the first sale.

## 8. Accessibility and layout (P2)
Largest system font step, 320 px width, no horizontal scroll, 48 px targets, colour never the only debt signal (K08 §5), focus order on pending cards. Re-run the K14 §4 overflow matrix after §1–§7.

## 9. Not changing
The parser, ledger, invariants, tax config, bill numbering, consent rules, and the deterministic fallback when the local model is down (DECISIONS §10).

## 10. Checks (spec level)
- `npm test` stays green after every item; `npm run eval` prints `EVAL x/y` with no scenario weakened.
- New tests named in each item exist and pass.
- Browser pane at 360 × 780 and 1280 × 800: walk add customer from contacts → credit sale by text → read-back → confirm → send bill on WhatsApp link → send reminder; no horizontal scroll, no silent failure.
- `npm run gate` still passes, with G7 (K15) pending until Phase B.
