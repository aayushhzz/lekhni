// K23 §4. Fixed rule-floor templates per language. Every number is passed in already formatted from a fact; nothing here
// computes a figure. Names are for the shopkeeper's own screen only, never logged (K11). No forbidden, threat, causal or
// prediction words (checked by the tests in advisor.test.ts).
import type { Lang } from "../engine/types";

export type RuleKey =
  | "remind" | "collect_phone" | "ask_short" | "ask_unknown" | "info_concentration" | "review_item" | "add_commitment";

export const TEXT: Record<Lang, Record<RuleKey, string>> = {
  hinglish: {
    remind: "{name} ka {balance} baaki hai, {days} din se koi payment nahi aaya. Reminder bhejein?",
    collect_phone: "{name} ka {balance} baaki hai, par phone number aur consent abhi nahi hai. Pehle consent lein.",
    ask_short: "{due} tak cash {shortfall} kam ho sakta hai. Kaun si udhaar pehle maangein?",
    ask_unknown: "{due} ko {need} dene hain. Aaj cash kitna hai? Entry karein.",
    info_concentration: "Ek customer par {balance} baaki hai (kul {total}). Udhaar par nazar rakhein.",
    review_item: "{count} bill line mein tax rate nahi hai. Item list mein tax set karein.",
    add_commitment: "Pichhle kharche the, par abhi koi kharcha khula nahi hai. Naya kharcha jodein?",
  },
  en: {
    remind: "{name} owes {balance}, no payment for {days} days. Draft a reminder?",
    collect_phone: "{name} owes {balance}. No phone with consent yet. Record consent first.",
    ask_short: "Cash check: {shortfall} short by {due}. Which credit to collect first?",
    ask_unknown: "{need} due by {due}. How much cash is on hand today?",
    info_concentration: "One customer owes {balance} of {total} outstanding.",
    review_item: "{count} bill line(s) have no tax rate. Set the tax in the item list.",
    add_commitment: "You have entered expenses before, but none is open now. Add one?",
  },
  hi: {
    remind: "{name} का {balance} बाकी है, {days} दिन से कोई भुगतान नहीं आया। रिमाइंडर का मसौदा बनाएं?",
    collect_phone: "{name} का {balance} बाकी है। सहमति वाला फ़ोन नंबर अभी नहीं है। पहले सहमति दर्ज करें।",
    ask_short: "{due} तक नकद {shortfall} कम है। कौन सी उधारी पहले वसूलें?",
    ask_unknown: "{due} को {need} देने हैं। आज कितना नकद है?",
    info_concentration: "एक ग्राहक पर {balance} बाकी है (कुल {total})।",
    review_item: "{count} बिल लाइन में टैक्स दर नहीं है। आइटम सूची में टैक्स सेट करें।",
    add_commitment: "पहले खर्चे दर्ज थे, पर अभी कोई खर्च खुला नहीं है। नया खर्च जोड़ें?",
  },
};

export function fill(template: string, vars: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => vars[key] ?? "");
}
