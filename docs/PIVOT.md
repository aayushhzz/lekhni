# Lekhni — B2B trader pivot

Status: decided 13 Dec 2026. This is the single source for the pivot. Locked rules are in [DECISIONS.md](DECISIONS.md) (L1–L8). Build order is in [../specs/README.md](../specs/README.md).

## 1. What Lekhni is now
An AI cash-flow and receivables assistant for Indian B2B traders, wholesalers and service contractors. It records credit sales, payments and supplier dues by voice or text, bills GST-registered customers with CGST/SGST where the shop's own item table has a rate, and tells the owner what is due, what is overdue and what cash is short.

Lekhni does not file GST, keep a full set of books, or give credit.

## 2. Target customer
- **First customer:** the B2B trader or wholesaler. GST-registered, sells on 15–30 day credit to contractors and retailers, owes distributors and suppliers on fixed dates. Anchor persona: *Mehta Electricals & Hardware* (illustrative, not a real shop).
- **Second customer:** the service contractor who bills milestones (*Apex Print & Signage Studio*, illustrative). Same engine, same presets family.
- **Out of focus:** kirana and retail counters. They are not a target for v1, and no copy, demo or pitch should position Lekhni for them.

## 3. The pain
- Cash is tied up in overdue receivables while a supplier bill is due. Example in the demo: ₹50,000 distributor bill due in 3 days, ₹15,000 cash on hand, ₹35,000 shortfall.
- Owners track credit in notebooks or WhatsApp and reconcile by hand, which takes time and causes disputes.
- Desktop accounting tools (Tally, Zoho Books) are built for accountants, not for an owner with busy hands.

## 4. Scope (v1)
Full detail in DECISIONS §12.

**In:**
- Client receivables: khata per client, credit sales, payments, reversals, bills with CGST/SGST where a rate is set (L5).
- Supplier payables as dated commitments: label, amount, due date, paid status. No supplier invoices, no input tax credit.
- Cash position and shortfall, with the arithmetic shown.
- Morning briefing, overdue list, collection reminders. The owner taps to send each one.
- AI advisor and "ask your business", with a rule-based fallback that always works.
- Summaries for today, this week and this month.

**Out:**
- GST return preparation or filing.
- Purchase bills, supplier invoices, input tax credit, supplier ledgers.
- Inventory valuation beyond the item list.
- P&L, balance sheet, bank reconciliation, Tally export.
- Lending, credit scoring, in-app payment collection.
- Multi-branch and multi-user approval.

## 5. Product principles
1. **Money is exact.** Integer paise. Append-only ledger. Undo is a reversal (L1, L2).
2. **Every money write is read back and confirmed** by the owner (L3).
3. **The model never writes money and never invents a figure.** AI suggestions are checked against the ledger before they show (see §6).
4. **Tax comes only from the shop's item table.** Missing rate means "tax not set", never GST-ready (L5).
5. **Owner taps every outgoing message.** No automatic reminders in v1.
6. **Explain the arithmetic.** Every alert shows the ₹ figures behind it.

## 6. Local AI stack
All AI is optional. Without it, the app runs on rules and says so in one line.

| Job | Model | Guard |
|---|---|---|
| Intent and routing | `qwen3:4b-instruct` | temperature 0, no thinking, JSON enum |
| Advisor (K23) | `deepseek-r1:8b` | single pass, JSON schema, numbers checked against the ContextPack |
| Multilingual Q&A and briefing phrasing | `qwen3:8b` | phrasing only; every number preserved |
| Client and item matching | `nomic-embed-text` | local embeddings |
| Voice out | Kokoro-82M (`kokoro-onnx`) on `:5055` | falls back to edge-tts, then browser voice |
| Voice in | Not chosen yet (G4). Candidates: phone's built-in speech or a cloud provider | speech is optional; typing always works |

**Limit:** the model client only talks to localhost (DECISIONS §10). A phone or a non-Mac computer cannot reach the AI features until that is decided.

## 7. Presets
Two B2B presets ship in the app:
- `trader`: Mehta Electricals & Hardware (default demo).
- `service`: Apex Print & Signage Studio.

The retail preset was removed in this pivot.

## 8. Status (13 Dec 2026)
- Ledger, parser, conversation engine, billing and voice flow are built and tested (see [HANDOFF.md](HANDOFF.md)).
- Advisor, briefing, cash radar, collections and command-center UI are built on `main`.
- Simulated pilot (120 days, invented data) reconciles to ₹0.00. It is not evidence about real shops.
- Not yet verified: GST thresholds and rates (G1), processor agreement and consent text (G2), UPI link format (G3), speech provider (G4), release gate (G5), offline test on a phone (G6), WhatsApp templates (G7).

## 9. Open decisions
1. **Pricing.** DECISIONS §6 says ₹99–199 (kirana-era hypothesis). The deck once said ₹299–499. Needs one figure for B2B, tested in the pilot (K12 §4).
2. **AI on phones and non-Mac computers.** DECISIONS §10.
3. **Market size.** No figure is cited yet. Source the B2B trader and contractor count (GST-registered, credit-selling) before any external use.
4. **Distribution.** Wholesaler and distributor referral is the working plan, to be tested with a real distributor. The distributor's own salesmen are the channel, not the owner's network.

## 10. Sources before any external claim
- GST thresholds, composition limits and rate schedule by state: CBIC notifications, checked by a chartered accountant (G1).
- UPI deep-link format: NPCI documentation (G3).
- Market size: a published source with a date.
- Any deck figure must cite its source and date (K12 §1).
