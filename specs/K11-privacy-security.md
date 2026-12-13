# K11 — Privacy and security

**Goal:** a shop's khata and its customers' details are private, secure, and handled within India's Digital Personal Data Protection Act, 2023 (DPDP Act) and its rules.
**Depends on:** K03, K09, K10. **Budget:** 2 h for the controls, plus a legal review before the pilot.

## 1. Who is who under the DPDP framework (to confirm with a lawyer)
- The **shop** decides why and how customer data is used, so it is the data fiduciary for its own customers.
- **Lekhni** stores and processes that data on the shop's behalf. We plan to act as a processor. This needs a written agreement with each shop before the pilot. That's a pilot gate (K12).
- Customers have rights: to know what's held, to correct it, and to ask for erasure. The shop handles the request, and the app has a "delete this customer" action that erases the phone number and name and keeps anonymised ledger totals for the shop's tax records.

## 2. Data we hold
| Data | Why | Where | Kept for |
|---|---|---|---|
| Shop profile and tax status | Bills | Device + server | While account is active |
| Customer name, phone (with consent), balance | Khata | Device + server | Until the shop deletes it |
| Ledger entries, bills | Accounts and tax records | Device + server | As the shop's tax records require (accountant to confirm period, typically several years; do not promise a number until confirmed) |
| Voice audio | Transcription | Not kept (K06 §6) | Not stored |
| Transcripts | Source of an entry | Device + server, with the entry | As the entry |
| Logs | Debugging | Server | 30 days, no personal data in logs (K11 §4) |

## 3. Controls
- **Consent** for each customer's phone number (K10 §4), recorded with a time.
- **Encryption:** TLS in transit. Phone numbers and customer names encrypted at rest on the server with a per-shop key. The key is in a managed key store, not in the code.
- **Device:** IndexedDB data is not encrypted by the browser. Offer a device lock prompt (PIN) for the app, optional but on by default for the owner's device. Weak protection, stated honestly in the UI.
- **Access:** roles (K10 §1) checked on each server write. Server queries always filter by shop id; a test fails if a query can run without one.
- **Backups:** the export file (K09 §4) is the shop's own file. We warn that it contains customer data.
- **No sale of data, no advertising, no third-party analytics** that receive customer data. Analytics events carry only shop-level counters.
- **Third parties that touch data:** the speech provider (K06), the OTP/SMS provider, the hosting provider. Each has a data processing agreement and a retention setting before pilot.

## 4. Logging rule
- Logs never include the transcript, a customer name, a phone number or an amount. Each log line carries an opaque shop id and an event name only. A unit test scans the logger for banned fields.

## 5. Requests and incidents
- A "delete my data" request for a customer: the shop deletes the customer from the app. The server deletion runs within 24 hours.
- A breach would be reported to the shops with the facts we know, as the DPDP rules require. The incident steps are written before pilot (`docs/incident.md`).

## 6. Checks
- `src/security/*.test.ts`:
  - a server query without a shop id is rejected;
  - the logger refuses a payload containing a phone number pattern or a `transcript` field;
  - a customer deletion removes the phone and name and keeps the ledger totals;
  - a counter-role user cannot delete a customer;
  - `src/security/logCalls.test.ts`: no app module calls `console` directly, so every log goes through the logger.
- Legal gate: a lawyer's review of the processor agreement and the consent text, recorded in `docs/legal-review.md` before the pilot starts.
