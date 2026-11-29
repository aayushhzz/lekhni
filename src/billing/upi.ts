// K07 §4. Static UPI payment request link. No network call; the shop's UPI app does the payment.
// shortcut: link format is the documented upi://pay form, not yet checked against current NPCI docs, check before release.

import { assertPaise } from "../domain/money";

const UPI_ID_RE = /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$/;

export function isValidUpiId(upiId: string): boolean {
  return UPI_ID_RE.test(upiId);
}

/** am is always two decimals ("120.00"), built from integer paise with no float maths. */
export function upiPayLink(p: { upiId: string; payeeName: string; amountPaise: number; billNumber: string }): string {
  if (!isValidUpiId(p.upiId)) throw new RangeError("UPI ID is not in a valid form");
  if (p.payeeName.trim() === "") throw new RangeError("payee name is needed for a UPI request");
  assertPaise(p.amountPaise);
  if (p.amountPaise <= 0) throw new RangeError("UPI request amount must be above zero");
  const am = `${Math.floor(p.amountPaise / 100)}.${String(p.amountPaise % 100).padStart(2, "0")}`;
  const pairs: [string, string][] = [
    ["pa", p.upiId],
    ["pn", p.payeeName],
    ["am", am],
    ["tn", p.billNumber],
    ["cu", "INR"],
  ];
  return `upi://pay?${pairs.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}
