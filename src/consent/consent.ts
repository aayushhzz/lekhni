// K10 §4, K11 §3. A customer's phone number is saved only with a time-stamped consent record from the shop.
// Without consent the phone is refused and nothing is changed.
import { authorize } from "../auth/roles";
import type { Actor } from "../auth/writes";
import { AuthError } from "../auth/types";
import { normalizePhone } from "../auth/auth";
import type { CustomerRecord } from "../shop/shop";

export interface ConsentRecord {
  at: string;          // ISO-8601, passed in
  recordedBy: string;  // member id of the person who ticked it
}

/** What the owner or counter ticked: "Customer ne bataya / haan". Only `given: true` counts. */
export interface ConsentInput {
  given: boolean;
  at: string;
}

/**
 * Saves a phone number on a customer. Requires consent from this call, unless the same number already has
 * consent on record. Returns the new customer list; the input list is untouched when this throws.
 */
export function savePhone(
  actor: Actor, customers: CustomerRecord[], customerId: string, rawPhone: string, consent: ConsentInput | null,
): CustomerRecord[] {
  authorize(actor.role, "customer.write");
  const c = customers.find((x) => x.id === customerId);
  if (!c) throw new AuthError("customer not found", "invalid");
  if (c.shopId !== actor.shopId) throw new AuthError("record belongs to another shop", "wrong_shop");
  if (c.deletedAt) throw new AuthError("customer was deleted", "invalid");
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new AuthError("phone is not a valid Indian mobile number", "bad_phone");

  // Same number, already consented: nothing new to record.
  if (c.phone === phone && c.consent) return customers;

  if (!consent || consent.given !== true) {
    throw new AuthError("customer's consent is needed before saving a phone number", "consent_required");
  }
  if (!Number.isFinite(Date.parse(consent.at))) throw new AuthError("consent time is not a valid date", "invalid");
  const record: ConsentRecord = { at: consent.at, recordedBy: actor.memberId };
  return customers.map((x) => (x.id === customerId ? { ...x, phone, consent: record } : x));
}
