// K21 §4. Fixed reminder templates: three tone levels in three languages. Code fills in the shop name, the customer
// name, the amount (formatted once from integer paise) and the UPI link. No model writes the amount, name or link.
import { formatINR } from "../domain/money";
import { isValidUpiId, upiPayLink } from "../billing/upi";
import type { Lang } from "../engine/types";

export type Level = 1 | 2 | 3;

export interface DraftInput {
  lang: Lang;
  level: Level;
  shopName: string;
  customerName: string;
  balancePaise: number;
  upiId: string | null;
}

interface Fill { shop: string; name: string; amount: string; link: string }
type Tpl = (f: Fill) => string;

const payLabel: Record<Lang, string> = { en: "Pay by UPI", hi: "UPI से भुगतान", hinglish: "UPI se payment" };

// T1/T2: no threat, legal or penalty words, no forbidden status words (K05 §6). Checked by findForbidden in the tests.
export const TEMPLATES: Record<Lang, Record<Level, Tpl>> = {
  en: {
    1: (f) => `Hello ${f.name}, a friendly reminder from ${f.shop}: your balance is ${f.amount}. Pay when you can.${f.link}`,
    2: (f) => `Hello ${f.name}, ${f.shop} here. Your balance of ${f.amount} is still open. Please pay when you can.${f.link}`,
    3: (f) => `Hello ${f.name}, ${f.shop} here. Your balance of ${f.amount} is overdue. Please pay it this week. Thank you.${f.link}`,
  },
  hinglish: {
    1: (f) => `Namaste ${f.name}, ${f.shop} ki taraf se yaad dilana: aapka balance ${f.amount} hai. Jab sahuliyat ho, payment kar dijiye.${f.link}`,
    2: (f) => `Namaste ${f.name}, ${f.shop} se. Aapka ${f.amount} ka balance abhi khula hai. Kripya jab ho sake payment kar dijiye.${f.link}`,
    3: (f) => `Namaste ${f.name}, ${f.shop} se. Aapka ${f.amount} ka balance pichle kuch samay se baki hai. Kripya is hafte payment kar dijiye. Dhanyavaad.${f.link}`,
  },
  hi: {
    1: (f) => `नमस्ते ${f.name}, ${f.shop} की ओर से याद दिलाना: आपका बकाया ${f.amount} है। जब सुविधा हो, भुगतान कर दें।${f.link}`,
    2: (f) => `नमस्ते ${f.name}, ${f.shop} की ओर से। आपका ${f.amount} का बकाया अभी खुला है। कृपया जब हो सके भुगतान कर दें।${f.link}`,
    3: (f) => `नमस्ते ${f.name}, ${f.shop} की ओर से। आपका ${f.amount} का बकाया कुछ समय से बाकी है। कृपया इस हफ्ते भुगतान कर दें। धन्यवाद।${f.link}`,
  },
};

// Words the reminder text must never contain (K21 T1, T2). Latin words are matched whole; Hindi terms as substrings.
const FORBIDDEN_RE = /\b(loans?|legal|court|police|penalty|interest|submitted|filed|approved|guaranteed|threat)\b|ब्याज|जुर्माना|कोर्ट|पुलिस|कानूनी|धमकी/i;

export function findForbidden(text: string): string[] {
  const m = text.match(new RegExp(FORBIDDEN_RE.source, "gi"));
  return m ?? [];
}

/** The text for one reminder. Amount is the ledger balance in paise, formatted once. The UPI link only with a valid UPI ID. */
export function draftReminder(d: DraftInput): string {
  if (d.balancePaise <= 0) throw new RangeError("a reminder is only drafted for a balance above zero");
  const amount = formatINR(d.balancePaise);
  const link = d.upiId && isValidUpiId(d.upiId)
    ? `\n${payLabel[d.lang]}: ${upiPayLink({ upiId: d.upiId, payeeName: d.shopName, amountPaise: d.balancePaise, billNumber: "Baaki" })}`
    : "";
  return TEMPLATES[d.lang][d.level]({ shop: d.shopName, name: d.customerName, amount, link });
}
