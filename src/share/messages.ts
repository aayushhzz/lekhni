// K15 §1.3. Message text for wa.me links (Phase A). One table, three languages, same keys (as src/engine/replies.ts).
// Pure: no clock, no fetch, no logging. Amounts arrive as integer paise and are formatted once here (L1).
// Nothing here is sent automatically; the user taps send in their own WhatsApp.
import { assertPaise, formatINR } from "../domain/money";
import type { Lang } from "../engine/types";

export type MessageKind = "bill" | "payment_received" | "reminder" | "statement";

export interface MessageContext {
  shopName: string;
  customerName?: string;
  billNumber?: string;
  totalPaise?: number;
  amountPaise?: number;
  balancePaise?: number;
  upiLink?: string | null;
  statementLines?: string[];   // formatted lines, oldest first; only the last 10 are used
}

const need = <T>(v: T | undefined, what: string): T => {
  if (v === undefined) throw new RangeError(`message needs ${what}`);
  return v;
};
const rupees = (paise: number | undefined, what: string): string => formatINR(assertPaise(need(paise, what)), { alwaysPaise: true });

type Tpl = (c: MessageContext) => string;
type Table = Record<MessageKind, Record<Lang, Tpl>>;

/** UPI line for bill and reminder, only when the shop has a UPI ID (K07 §4). */
const payLine = (lang: Lang, upiLink: string | null | undefined): string => {
  if (!upiLink) return "";
  if (lang === "hi") return `\nUPI से भुगतान: ${upiLink}`;
  if (lang === "hinglish") return `\nUPI se payment: ${upiLink}`;
  return `\nPay by UPI: ${upiLink}`;
};

const to = (c: MessageContext): string => c.customerName ? ` ${c.customerName}` : "";

const TABLE: Table = {
  bill: {
    en: (c) => `Hello${to(c)}, your bill ${need(c.billNumber, "billNumber")} from ${c.shopName} is ${rupees(c.totalPaise, "totalPaise")}.${payLine("en", c.upiLink)}`,
    hi: (c) => `नमस्ते${to(c)}, ${c.shopName} का बिल ${need(c.billNumber, "billNumber")}, कुल ${rupees(c.totalPaise, "totalPaise")}।${payLine("hi", c.upiLink)}`,
    hinglish: (c) => `Namaste${to(c)}, ${c.shopName} ka bill ${need(c.billNumber, "billNumber")}, total ${rupees(c.totalPaise, "totalPaise")}.${payLine("hinglish", c.upiLink)}`,
  },
  payment_received: {
    en: (c) => `Thank you${to(c)}. We received ${rupees(c.amountPaise, "amountPaise")} at ${c.shopName}. Balance now ${rupees(c.balancePaise, "balancePaise")}.`,
    hi: (c) => `धन्यवाद${to(c)}। ${c.shopName} को ${rupees(c.amountPaise, "amountPaise")} मिले। अभी बकाया ${rupees(c.balancePaise, "balancePaise")}।`,
    hinglish: (c) => `Shukriya${to(c)}. ${c.shopName} ko ${rupees(c.amountPaise, "amountPaise")} mile. Abhi balance ${rupees(c.balancePaise, "balancePaise")}.`,
  },
  reminder: {
    en: (c) => `Hello${to(c)}, a friendly note from ${c.shopName}: your balance is ${rupees(c.balancePaise, "balancePaise")}. Pay when you can.${payLine("en", c.upiLink)}`,
    hi: (c) => `नमस्ते${to(c)}, ${c.shopName} की ओर से: आपका बकाया ${rupees(c.balancePaise, "balancePaise")} है। जब सुविधा हो, भुगतान कर दें।${payLine("hi", c.upiLink)}`,
    hinglish: (c) => `Namaste${to(c)}, ${c.shopName} ki taraf se: aapka balance ${rupees(c.balancePaise, "balancePaise")} hai. Jab sahuliyat ho, payment kar dijiye.${payLine("hinglish", c.upiLink)}`,
  },
  statement: {
    en: (c) => `Statement${to(c)} from ${c.shopName}:\n${lastTen(c).join("\n")}\nBalance: ${rupees(c.balancePaise, "balancePaise")}.`,
    hi: (c) => `${c.customerName ?? "ग्राहक"} का हिसाब, ${c.shopName} से:\n${lastTen(c).join("\n")}\nबकाया: ${rupees(c.balancePaise, "balancePaise")}।`,
    hinglish: (c) => `${c.customerName ?? "Customer"} ka hisaab, ${c.shopName} se:\n${lastTen(c).join("\n")}\nBalance: ${rupees(c.balancePaise, "balancePaise")}.`,
  },
};

function lastTen(c: MessageContext): string[] {
  return (c.statementLines ?? []).slice(-10);
}

/** Builds the text for one message. Throws RangeError when a value the kind needs is missing. */
export function buildMessage(kind: MessageKind, ctx: MessageContext, lang: Lang): string {
  return TABLE[kind][lang](ctx);
}

/** Every kind and language, for tests and the gate. */
export const MESSAGE_KINDS: MessageKind[] = ["bill", "payment_received", "reminder", "statement"];
export const MESSAGE_LANGS: Lang[] = ["hi", "hinglish", "en"];
