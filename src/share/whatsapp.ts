// K15 §1.1–1.2. wa.me link for Phase A. It opens the user's own WhatsApp with the text filled in; the user taps send.
// Lekhni sends nothing. No link without a recorded customer consent (L8). Pure: no logging, no fetch.
import { normalizePhone } from "../auth/auth";

/** "+919876543210" → "919876543210" (the digits wa.me wants). Null when the number is not a valid mobile. */
export function waDigits(rawPhone: string): string | null {
  const e164 = normalizePhone(rawPhone);
  return e164 ? e164.slice(1) : null;
}

/** Null unless the customer has a phone AND recorded consent. The text is url-encoded (Devanagari included). */
export function whatsAppLink(rawPhone: string | null, consented: boolean, text: string): string | null {
  if (!consented || rawPhone === null) return null;
  const digits = waDigits(rawPhone);
  if (!digits) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
