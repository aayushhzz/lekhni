# K16 — Contact sync: bring customers in from the phone book

**Goal:** a shopkeeper fills the khata with real customers in under a minute by picking from the phone's contacts, and the app can name, match and message them without retyping numbers. Nothing is read or saved without the shop's and the customer's consent.
**Depends on:** K03 (customer record), K10 (consent, `normalizePhone`), K11 (privacy), K09 (sync), K04/K05 (customer resolution C1–C5). **Budget:** 4 h.

## 1. What "sync" means here
**One-way, user-picked import** from the phone's contacts into Lekhni's customer list. Not a background mirror. Lekhni never uploads the whole address book and never writes to the phone's contacts.

## 2. Customer record (extends `CustomerRecord` in `src/shop/shop.ts`)
```ts
interface CustomerRecord {
  id; shopId; name; deletedAt;
  phone: string | null;              // E.164 digits "91XXXXXXXXXX"
  consent: ConsentRecord | null;     // K10 §4, required before phone is saved
  whatsappOptIn: ConsentRecord | null; // K15 §4
  source: "typed" | "voice" | "contact_pick" | "csv";
  aliases: string[];                 // spoken variants: "Sharma ji", "शर्मा जी", "Sharmaji"
  contactRef: string | null;         // opaque id from the picker, local only, never synced to server
}
```
The Session customer type used by the UI today (`{id, name, phoneLast4, lastVisit}`) is replaced by a view derived from this record (see K17 §2.1). Existing data migrates with `source: "typed"`, `aliases: []`, nulls elsewhere. A migration test is required (K09 §4).

## 3. Import paths
1. **Contact Picker API** (`navigator.contacts.select(["name","tel"], {multiple: true})`) where supported (Chrome on Android). The user sees the phone's own picker and chooses contacts; the app receives only what was chosen. Primary path.
2. **vCard / CSV file import** where the picker is missing (iOS Safari, desktop): upload a `.vcf` or a CSV (`name, phone`). Parsed on the device; the file is not uploaded.
3. **Paste list:** a textarea accepting "name, number" lines, for a shop that copies from a notebook or from the Wispr dictation box.
No path asks for the whole address book, and none runs without a user tap.

## 4. Import flow (one screen, one decision)
1. Pick or upload → app shows a **preview table**: name, normalized phone, status badge: `new`, `already in khata` (match), `check name` (similar to an existing customer), `bad number`.
2. **Matching (never merge silently, C3):** same normalized phone → `already in khata`, shown, not duplicated. Similar name only (via `matchCustomers`) → `check name`, unticked by default; owner chooses *add as new* or *skip*. Never auto-merge two customers.
3. **Consent step, once for the batch:** a single plain-language line: "Inka number khata ke liye save karna hai. Customer ki ijazat li hai?" with a required tick that records `consent {at, recordedBy}` for every row saved in the batch. Unticked → contacts are imported **name only, no phone** (a valid choice). Consent is never pre-ticked. Batch consent wording is added to the lawyer review (G2).
4. **Whatsapp opt-in** is a separate optional tick, off by default (K15 §4).
5. **Confirm button states the count:** "12 customer jodein". Nothing is saved before it. Result: one summary line, with an undo that soft-deletes this batch's new customers (customers hold no money until an entry exists; if any has entries, undo skips that customer and says so).
6. Customers created this way have balance 0 and no ledger entries. **No money is created by an import** (L1–L3 untouched).

## 5. Phone and name hygiene
- `normalizePhone` is the only normalizer. Accept `+91`, `0`-prefix, spaces and dashes. Reject landlines and anything that is not a 10-digit Indian mobile starting 6–9. Show the reason in the preview, don't drop the row silently.
- Duplicate numbers inside one import: keep the first, flag the rest `duplicate`.
- Names: trim, collapse spaces, keep Devanagari as is. Generate aliases at import: transliteration is **not** invented. Only add the contact's own name variants and the honorific-stripped form ("Sharma ji" → "Sharma") so `matchCustomers` can resolve a spoken "Sharma ji ko 200 udhaar". Aliases that collide with another customer's name are refused and the row goes to `check name`.

## 6. Voice and parser interplay (K04, K05)
- Customer resolution searches `name` and `aliases`. Two matches → the engine asks which one (C3), showing the last 4 digits of the phone to tell them apart (this is what `phoneLast4` was for).
- The parser still never guesses a customer (L4). An unknown name still goes to "naya khata?" (C4); the new flow adds a one-tap "Contacts se chunein" option to that question where the picker exists.

## 7. Sync across devices (K09)
- Customer upserts follow K09 §3: last-write-wins by `updatedAt`, phone changes ask for confirmation, and `contactRef` is **excluded from the outbox payload** (device-local).
- Server stores the phone encrypted per shop (K11 §3). Role check: counter role may add customers from contacts only if `customer.write` allows it (`src/auth`); otherwise the button is hidden.

## 8. Privacy
- The raw contact list is held in memory only for the preview and is discarded on confirm or cancel. Unticked rows are never stored, not even hashed.
- No contact data in logs or analytics (K11 §4). The permission prompt is the browser's own; if denied, show the file/paste paths without nagging.
- Removing a customer follows K11 §5 and also clears aliases, `contactRef` and opt-in.
- A "Contacts se hataein" (remove phone) action on a customer clears phone, consent and opt-in together and keeps the name and ledger.

## 9. Out of scope
Two-way sync, auto-updating names when the phone book changes, importing photos, Google/iCloud account sync, reading call logs or SMS, a server-side address-book match.

## 10. Checks
- `src/shop/contacts.test.ts`:
  - same number twice in one import → second flagged `duplicate`;
  - existing customer with the same normalized phone → `already in khata`, nothing added;
  - similar-name-different-number → `check name`, not auto-added;
  - landline / 9-digit / `+1` numbers → `bad number` with a reason;
  - consent unticked → customers saved with `phone: null`, `consent: null`;
  - consent ticked → every saved phone has a `consent` with the passed-in time and member id;
  - batch undo removes only customers with no entries and reports the skipped ones;
  - import creates zero ledger entries (ledger state byte-identical).
- `src/shop/migration.test.ts`: old customer shape migrates to the new record without loss.
- Engine eval (`evals/scenarios/conversation/`): "Sharma ji ko 200 udhaar" resolves through an alias; two "Sharma" customers produce a pick question with last-4 digits.
- Privacy test (K11): importing a contact list leaves no phone number or name in log output.
- Browser pane at 360 × 780: file import of a 5-row CSV with one duplicate and one bad number shows the right badges, requires the consent tick for phones, and lands on the khata list with no horizontal scroll.
