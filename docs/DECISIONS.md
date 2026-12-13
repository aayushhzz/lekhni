# Lekhni — product and domain decisions

Status: decided 29 Nov 2026. Name chosen 29 Nov 2026: Lekhni (pending trademark check). Specs for each build step are in [../specs/README.md](../specs/README.md).

## 1. The product in one line
A phone app where a kirana (neighbourhood grocery) shopkeeper speaks a sale, credit or payment in Hindi or Hinglish, and gets a correct khata (credit ledger) entry and a GST-ready bill.

## 2. Who pays and who uses it
- **User:** the shopkeeper and one or two family members who run the counter.
- **Buyer:** the same person. Shopkeepers pay for things that save them money or time. Customers don't pay.
- **Not the buyer:** the customer whose name is in the khata. Their data is still sensitive (see K11).
- **Sign-up path:** through shopkeepers themselves, in person, in a local market, through distributors and wholesalers (who already visit every shop), and through trade associations. This is the hard part (see §6).

## 3. Why this has a wide base
- India has roughly 12 to 13 million kirana stores, and most still run khata in notebooks. These figures are commonly cited and need to be checked against a current source before any deck or pitch uses them (task K12).
- Almost every shop sells on credit to regulars. Credit tracking is a daily pain, so the value is immediate.
- The product works for any small retailer that sells on credit, so it can widen to pharmacies, dairies and tea-stalls later.

## 4. What the MVP does
1. Voice or text command for a sale, credit sale, payment, or query.
2. Read-back and confirmation before every money entry.
3. Customer khata with balance, history and an undo that works through reversal (never deletion).
4. Bill (invoice) per sale: shop name, GSTIN (optional), bill number, items, quantities, tax, total.
5. Share the bill and a UPI payment request by WhatsApp or SMS.
6. Daily total and "who owes how much" list.
7. Works with poor internet: entries are queued and synced later (K09).

## 5. Out of scope for MVP
- Full GST filing or return preparation. We produce invoices that the shop's accountant can use. We don't file returns.
- Inventory and stock counts beyond a simple item list. Stock is a v2 feature.
- Lending money or any credit scoring. We track credit the shop gives; we don't give credit.
- Payment collection in-app. We generate a UPI payment request; the money moves in the user's own UPI app.
- Multi-branch chains, accounts for suppliers, purchase bills.

## 6. The hard part: sign-up
The product only works if the shopkeeper uses it daily. Distribution plan:
- Start with 10 shops in one locality, visited in person, with the founder entering their first week of khata.
- Partner with one wholesaler or distributor whose salesmen visit shops daily. A referral fee per activated shop is a strong incentive for them.
- Free for the first 30 days, then a small monthly fee (hypothesis: ₹99 to ₹199 per month; test it in the pilot, K12).

## 7. Decisions that are locked (until a spec changes them)
| ID | Decision | Why |
|---|---|---|
| L1 | All money stored as integer paise, never floating point | Rounding bugs in khata are the fastest way to lose trust |
| L2 | Ledger is append-only. Undo adds a reversal entry; nothing is deleted | Shopkeepers and auditors must be able to see what happened |
| L3 | Every money entry is read back and confirmed by the user before it is saved | Mis-heard numbers are the main voice risk |
| L4 | The parser never guesses an amount, a customer or an item. It asks | A wrong entry that looks confident is worse than a question |
| L5 | Tax rate and HSN code come from the shop's own item table. If missing, the bill says "tax not set" and is not marked GST-ready | We never invent a tax rate |
| L6 | Bill numbers are unique and gapless within a financial year | Required for invoices; gaps cause questions in audits |
| L7 | Voice is the main input, typing is always available, and speech is optional (no speech = typing) | Works on any phone |
| L8 | Customer phone numbers are personal data (DPDP Act 2023). Consent is recorded before a customer is saved with a phone number | Legal and trust |

## 8. Open decisions (need the pilot to answer)
- **Speech provider:** cloud speech (for example Sarvam, which handles Hinglish) versus the phone's built-in speech. This depends on accuracy and cost per shop per month (K06). Decide after measuring on 5 real shopkeepers' recordings.
- **Hosting:** shops need offline use, so the app is a mobile web app with local storage and a sync server. A native Android app is a later decision.
- **WhatsApp:** the WhatsApp Business API needs approval and per-message cost. Plan (K15): Phase A uses `wa.me` links from the shop's own phone; Phase B (Business API) is decided after the pilot and gate G7. Automated messages need a separate opt-in and default to off.
- **Pricing:** the fee hypothesis in §6 is untested.

## 9. Sources to verify before any external claim
- Number of kirana stores in India (K12)
- GST registration thresholds and composition scheme limits for the current year, by state (K02). Keep them in config, with a verified-on date, and have a chartered accountant check them before the pilot.
- UPI deep-link format for payment requests (K07)

## 10. Deferred: phone access to the local model (29 Nov 2026)
- **Decision:** phone compatibility is out of scope for now. The Ollama client stays on localhost only (`src/model/client.ts` refuses any other host). No LAN host, TLS or phone auth token is built.
- **Fallback kept:** when the model is not reachable, the app uses the deterministic parser and says so in one line.
- **Open questions, to answer before revisiting:**
  1. Which machine would run the model for a shop (a Mac, a mini-PC, or a hosted server)?
  2. How would the phone find it (a fixed LAN address, a local DNS name, or a tunnel)?
  3. When to revisit: after the pilot shows whether shops use AI suggestions enough to justify the setup.
- **Why:** the model is optional. Money and confirmation never depend on it, so the deferral does not block the pilot.
