# Lekhni — B2B trader pitch (one page)

**Cash-flow and receivables assistant for Indian B2B traders.** Speak or type a credit sale, a payment or a supplier due. Lekhni keeps the khata, bills with CGST/SGST where the item table has a rate, and shows what is due and where cash falls short.

Status and open items: [PIVOT.md](PIVOT.md).

## The customer
GST-registered traders and wholesalers who sell on 15–30 day credit to contractors and retailers, and pay suppliers on fixed dates. Second customer: service contractors who bill milestones.

## The problem
- Cash is tied up in overdue receivables while a supplier bill falls due.
- Credit is tracked in notebooks or WhatsApp. Reconciliation is manual and disputes are common.
- Desktop accounting tools are built for accountants, not for an owner between tasks.

## What Lekhni does (v1)
- Receivables: khata, credit sales, payments, reversals, bills.
- Supplier dues as dated commitments.
- Cash-shortage radar with the arithmetic shown.
- Morning briefing, overdue list, collection reminders that the owner sends with one tap.
- Advisor and "ask your business". Numbers come only from the ledger. A rule-based fallback always works.

## What Lekhni does not do
- File GST returns, prepare purchase bills or input tax credit, keep a P&L or balance sheet, lend money, or score credit.

## Trust
- Money is stored as integer paise, in an append-only ledger. Undo is a reversal.
- Every money entry is read back and confirmed by the owner.
- Tax rates come only from the shop's own catalogue. A missing rate is shown as "tax not set".
- Customer phone numbers need recorded consent.

## Open before any external claim
- Pricing for B2B (not yet chosen).
- Market size (not yet sourced).
- GST thresholds and rates (accountant review, G1).
- Phone and non-Mac access to the AI features (DECISIONS §10).
