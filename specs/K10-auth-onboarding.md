# K10 — Sign-in and shop onboarding

**Goal:** a shopkeeper signs in with the phone number they already use, sets up the shop in under 10 minutes, and gets back into the app on a new phone without losing anything.
**Depends on:** K03. **Budget:** 2 h.

## 1. Sign-in
- **Phone number + one-time code (OTP)** by SMS. The shop owner's number is the login (`Shop.ownerPhone`).
- The OTP provider is a choice to make alongside K06 (cost per SMS is a pilot-time check). Mark the provider's cost in `docs/` once chosen.
- A session lasts 30 days on a device, and the owner can sign out all devices from Setup.
- A family member can be added with their own phone number and a role: **owner** (everything) or **counter** (sales, payments, bills; cannot change tax or setup or delete). Roles are checked on the server for every write, not only in the UI.

## 2. Onboarding steps (target: under 10 minutes)
1. Sign in with OTP.
2. Shop name and town (free text).
3. Tax status (one question, with a one-line explanation of each option; default "not registered").
4. If registered: GSTIN, and state. The GSTIN format is checked, not verified against the government portal in MVP (K01 §9 note).
5. Bill prefix (default "KB").
6. UPI ID (optional, skippable).
7. Item table: "10 saamaan dalein" (add 10 items). Each item: name, price, unit. Tax rate and HSN only for regular shops, and the app says so, rather than asking for them to be left blank.
8. First sale done together with the pilot team. The app shows a short tour: mic, read-back, khata, bill.

Every step can be skipped and finished later, except tax status and shop name. The home screen shows what's missing ("Item table adhoora hai").

## 3. Device change
- A new phone signs in with OTP, then restores from the server snapshot (K09 §6), or from a backup file (K09 §4).
- The old device is signed out automatically if the owner chooses "naya phone" on the new one. Entries that haven't synced on the old device are kept there and shown as "pending".

## 4. Consent screen (K11)
- Before the first customer with a phone number is saved, the owner sees: what's stored (name, phone, balance), why (to show the right balance and send bills), who can see it (the shop and its family members), and how to delete it. They tick "Customer ne bataya / haan" once per customer. The consent time is saved on the customer.

## 5. Checks
- `src/auth/*.test.ts`: role checks for each write type (counter cannot change tax status, delete a customer, or cancel a bill issued more than a day ago); session expiry; a sign-out-all invalidates tokens.
- Onboarding timed in the pilot: median under 10 minutes across 5 shops (K12 target).
