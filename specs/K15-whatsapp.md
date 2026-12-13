# K15 — WhatsApp: share-link first, Business API second

**Goal:** a shopkeeper sends a bill, a payment reminder or a balance statement to a customer on WhatsApp in one tap, and (phase 2) the shop's Lekhni number can send these itself and receive replies, without ever breaking L1–L8.
**Depends on:** K07 (bills, UPI link), K10 (consent), K11 (privacy), K09 (outbox), K16 (contact phone numbers). **Resolves:** DECISIONS §8 "WhatsApp" open decision. **Budget:** phase A 3 h; phase B 6 h + Meta onboarding on calendar time.

## 0. Why two phases
The Business API needs a verified business account, approved message templates and a per-message fee. None of that is known until the pilot. So:
- **Phase A (ship now, no account, no cost):** `wa.me` deep links from the shopkeeper's own WhatsApp. The shop's own phone sends the message; Lekhni never touches WhatsApp servers.
- **Phase B (after pilot gate G7):** WhatsApp Business Platform (Cloud API) through a Lekhni server relay, for automated reminders and delivery status.
Phase B is built behind the `Messenger` interface (§2) so Phase A code does not change.

## 1. Phase A: share by link
1. **Send bill:** on a bill view and after a confirmed sale, a "WhatsApp" button opens `https://wa.me/<E.164 digits>?text=<url-encoded text>` when the customer has a consented phone (K10 §4). Without a phone: open the generic share sheet (K07 §3), as today.
2. **Phone number rules:** digits only with country code (`91` + 10 digits, from `normalizePhone` in `src/auth/auth.ts`). Never build a link from a number without a `consent` record (L8, hard rule 7).
3. **Message text** is built by one pure function `buildMessage(kind, ctx, lang)` in `src/share/messages.ts`, with all three languages in one table (same pattern as `src/engine/replies.ts`). Kinds: `bill`, `payment_received`, `reminder`, `statement`.
   - `bill`: shop name, bill number, total in rupees (display only), UPI link from K07 §4 if the shop has a UPI ID.
   - `reminder`: customer name, balance due, shop name, UPI link. Polite, no threat or deadline language. Never sent automatically in Phase A.
   - `statement`: last 10 entries and the balance, plain text.
4. **PDF:** `wa.me` cannot attach files. The bill button offers: (a) text-only message through `wa.me`, (b) PDF through the share sheet (existing `shareBill`), with a one-line hint to pick WhatsApp. No promise that the file is attached.
5. **Forbidden words** in every template and reply: "submitted", "filed", "approved", "guaranteed" (hard rule 9). A bill message never says "GST invoice" unless the bill is GST-ready (K07 §2).
6. **Nothing is marked paid or delivered** from a link open. The app records only `shared_at` on the bill (a local note, not a ledger entry) so the list can show "bheja gaya" (sent). Wording says "opened WhatsApp", not "delivered".
7. **Logs:** the phone number, the message body and the name never reach logs (K11 §4).

## 2. Messenger interface (both phases)
```ts
interface Messenger {
  send(req: { kind: MessageKind; toPhone: string; text: string; templateId?: string; ctxRef: string }): Promise<SendResult>;
}
type SendResult = { status: "opened" | "queued" | "sent" | "failed"; providerRef?: string; reason?: string };
```
- `LinkMessenger` (Phase A) returns `opened`. `CloudApiMessenger` (Phase B) calls the server relay.
- Sending is a **side effect after a confirmed write**, never before, and never changes the ledger. A failed send leaves the ledger untouched and shows one plain line (K17 §3).

## 3. Phase B: Business Platform (Cloud API)
Everything here is **to verify against Meta's current documentation and pricing before build**; this spec does not state fees, limits or template rules as facts.
1. **Server relay only.** The phone never holds the access token. The relay is a small server endpoint (`POST /v1/messages`), authenticated by shop session (K10), filtering by shop id (K11 §3). Tokens live in the managed key store, not code.
2. **Opt-in:** a customer receives automated messages only if (a) they have a phone with consent (K10 §4) **and** (b) a separate `whatsapp_optin` record exists (time, who recorded, wording shown). Phone consent alone is not enough. Opt-out ("STOP", "band karo") is honoured within one message, recorded, and blocks further sends. Opt-out check happens on the server.
3. **Templates:** business-initiated messages need pre-approved templates (bill, reminder, statement) in Hindi, Hinglish and English. Template text lives in `docs/whatsapp-templates.md` with variable lists. A message is sent only if its template status is recorded as approved in config. Never send free text outside the allowed reply window.
4. **Limits we set ourselves (not Meta's):** at most 1 automated reminder per customer per 7 days; the shop can lower it; the shop can switch automation off entirely. Default is **off**; the owner turns it on.
5. **Statuses:** webhook `sent / delivered / read / failed` updates a per-message log row `{messageId, billId?, customerId, status, at}`. This is a notification record, not a ledger entry. "Delivered" is shown only when the webhook says so.
6. **Inbound replies (optional, later):** customer replies are shown to the owner as read-only text in a "messages" list. Replies never create ledger entries. An inbound "paid hai" is a prompt for the owner to check UPI and record a payment through the normal read-back flow (L3, L4).
7. **Voice notes from WhatsApp** (K06 §3 item 4): out of scope here. Revisit after Phase B is stable. Audio is never stored (hard rule 8).
8. **Cost control:** each shop has a monthly message cap in config; at 80% the owner sees a notice; at 100% sends are refused with a clear line. Send counts are shop-level counters only (K11 §3).
9. **Failure:** relay down or no internet → the message is queued in the K09 outbox with `kind: "message"`, sent in order when online, dropped (with a visible "not sent" mark) after 24 h so a stale reminder never goes out days late.
10. **Data processing:** Meta is a third party that touches customer phone numbers. Add it to the K11 §3 third-party list and the processor agreement before Phase B is enabled (pilot gate G2 update).

## 4. Consent and privacy additions (K10, K11)
- Consent screen text gains one optional tick: "Customer ko WhatsApp par bill/reminder bheje jaa sakte hain". Separate from the phone tick. Recorded as `whatsappOptIn: {at, recordedBy} | null` on the customer (extension of K16 §2 record).
- Deleting a customer (K11 §5) also deletes the opt-in and message log rows for that customer.

## 5. Out of scope
Chatbots, marketing broadcasts, group messages, payment collection inside WhatsApp, sending without opt-in, reading the shop's personal WhatsApp chats.

## 6. Checks
- `src/share/messages.test.ts`: every kind × every language exists; no forbidden word; amounts come from paise through `formatINR` once; a reminder never contains a deadline or threat phrase (list in test); a bill that is not GST-ready never says "GST invoice".
- `src/share/whatsapp.test.ts`: link has `91` + 10 digits and url-encoded text; no link is built for a customer without consent; Devanagari text round-trips through encoding; the link builder never receives a name or number in logs (logger test from K11).
- Phase B: opted-out customer is refused server-side; second reminder inside 7 days is refused; unapproved template is refused; stale queued message is dropped after 24 h; a failed send leaves ledger state byte-identical.
- Browser pane at 360 × 780: send a bill to a consented customer, see `wa.me` open with the right text; a customer without a phone shows the share sheet.
- Gate: add **G7** to `scripts/gate.mjs` and `docs/pilot-review.md`: "WhatsApp templates approved and API pricing checked on <date>" before Phase B ships.
