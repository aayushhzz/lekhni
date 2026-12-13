# Lekhni — product and domain decisions

Status: L1–L8 decided 29 Nov 2026. Product scope and customer updated 13 Dec 2026 (B2B pivot, see [PIVOT.md](PIVOT.md)). Name chosen 29 Nov 2026: Lekhni (pending trademark check). Specs for each build step are in [../specs/README.md](../specs/README.md).

## 1. The product in one line
An AI cash-flow and receivables assistant for Indian B2B traders, wholesalers and service contractors. The owner speaks or types a credit sale, a payment or a supplier due, and gets a correct khata entry, a GST-ready bill where a rate is set, and a clear view of what is due and what cash is short.

## 2. Who pays and who uses it
- **User:** the business owner, and one or two staff who handle billing and collections.
- **Buyer:** the same owner. They pay for cash visibility and time saved on collections.
- **Not the buyer:** the client whose name is in the khata. Their data is still sensitive (see K11).
- **Sign-up path:** direct sales to GST-registered traders, plus a distributor or wholesaler referral channel (see §6).

## 3. Why this market
- Cash timing is the pain. Owners carry receivables from clients on 15–30 day credit while supplier bills fall due on fixed dates.
- The market size is not yet sourced. DECISIONS §9 lists it as a source to verify before any external claim.
- Service contractors who bill milestones are a second customer with the same engine.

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
- Multi-branch chains, purchase bills and supplier invoices with input tax credit. Supplier payables are in scope as dated amounts only (see §12).

## 6. The hard part: sign-up
The product only works if the owner uses it daily. Distribution plan (to test in the pilot):
- Start with 10 B2B traders in one market, visited in person, with the founder setting up their first week of receivables.
- Partner with one distributor whose salesmen already visit their trade customers. A referral fee per activated business is the incentive.
- Free for the first 30 days, then a monthly fee. The price is an open decision (§8).

## 7. Decisions that are locked (until a spec changes them)
| ID | Decision | Why |
|---|---|---|
| L1 | All money stored as integer paise, never floating point | Rounding bugs in khata are the fastest way to lose trust |
| L2 | Ledger is append-only. Undo adds a reversal entry; nothing is deleted | Owners and auditors must be able to see what happened |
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
- **Pricing:** no B2B figure is chosen yet. The earlier ₹99–199 hypothesis was for a different customer and is not carried over. Test price points in the pilot (K12 §4).

## 9. Sources to verify before any external claim
- Number of GST-registered B2B traders and wholesalers in the target market (K12)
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

## 11. Pivot target customer (13 Dec 2026)
- **Decision:** the first target customer is the **B2B trader or wholesaler** (GST-registered, 15–30 day credit to contractors and retailers, supplier payables on fixed dates). The second is the service contractor who bills milestones. Kirana and retail counters are out of focus.
- **Why:** the owner chose this. Receivables and supplier timing are where cash-flow risk and GST invoices matter most.
- **Open after this entry:** pricing (§8), phone access to AI (§10), market size (§9).

## 12. Scope for the B2B trader pivot (13 Dec 2026)
Recommended by the agent and accepted as the working scope. Owner may override any line; a change here needs a note in this section.

**In scope (v1):**
- Client receivables: khata per client, credit sales, payments, reversals, bills with CGST/SGST where the item table has a rate (L5 unchanged).
- Supplier payables as dated commitments: label, amount, due date, paid status. No supplier invoice, no input tax credit.
- Cash position and shortfall: cash on hand + payments promised by clients vs payables due. Arithmetic shown.
- Morning briefing, overdue list, collections reminders (WhatsApp/UPI link), owner taps every send (L3 style).
- AI advisor and "ask your business", with the rule-based fallback always working. Numbers come only from the ledger, as now.
- Simple summaries: today, this week, this month sales and collections. Not a P&L or balance sheet.

**Out of scope (v1):**
- GST return preparation or filing (GSTR-1, GSTR-3B). Invoices stay usable by the shop's CA (§5).
- Purchase bills, supplier invoices, input tax credit, supplier ledgers.
- Inventory and stock valuation beyond the item list (v2).
- P&L, balance sheet, depreciation, bank reconciliation, tally export.
- Lending, credit scoring, in-app payment collection.
- Multi-branch and multi-user approval workflows.

**Why:** the trader's pain is cash timing (who owes, what is due), not statutory filing. Supplier invoices and ITC add the GST filing risk that §5 already rules out, and they can't be verified in v1 (G1 still pending). Payables as dated amounts give the cash-shortage radar its input without that risk.

**Consequences:**
- K30 (B2B trader flow) builds on these lines. Any item not listed here is out until this section is amended.
- Pivot docs that mention "accounts" or "GST invoices" must be read as receivables and bills, not accounting.
- Positioning: "cash-flow and receivables assistant for B2B traders". Never "AI accountant" or "files GST".

