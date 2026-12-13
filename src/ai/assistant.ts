// Screen-aware AI assistant for Lekhni: offline-first smart fallback + optional Gemini / Ollama via native fetch.
// Hard rules: never mutates ledger directly, never invents tax rates or HSN codes (L5), never outputs forbidden words (K05 §6).
import { formatINR } from "../domain/money";
import type { Lang } from "../engine/types";
import type { AiAnswer, AiConfig, AiSuggestion, ScreenContext } from "./types";

export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash-lite";
export const DEFAULT_GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
export const DEFAULT_GEMINI_THINKING_BUDGET = 2048;

export const DEFAULT_OLLAMA_MODEL = "qwen3:4b-instruct";
export const DEFAULT_OLLAMA_BASE_URL = "http://localhost:11434";

const REQUEST_TIMEOUT_MS = 12_000;
const VALID_KINDS = new Set<AiSuggestion["kind"]>(["sale", "payment", "query", "advice"]);

/** K05 §6 & CLAUDE.md rule 9: words that must never appear in any assistant output. */
export const FORBIDDEN_WORDS_RE = /\b(submitted|filed|approved|guaranteed|loans?)\b/gi;

const SAFE_REPLACEMENTS: Record<Lang, Record<string, string>> = {
  en: {
    submitted: "noted",
    filed: "prepared",
    approved: "checked",
    guaranteed: "estimated",
    loan: "credit",
    loans: "credit",
  },
  hinglish: {
    submitted: "noted",
    filed: "prepared",
    approved: "checked",
    guaranteed: "estimated",
    loan: "udhaar",
    loans: "udhaar",
  },
  hi: {
    submitted: "नोट किया गया",
    filed: "तैयार",
    approved: "जाँचा गया",
    guaranteed: "अनुमानित",
    loan: "उधार",
    loans: "उधार",
  },
};

function stripThinkTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

/** Removes <think> blocks and replaces K05 §6 forbidden words safely in the active language. */
export function sanitizeReply(text: string, lang: Lang = "hinglish"): string {
  const cleaned = stripThinkTags(text.replace(/[\u200B-\u200D\uFEFF]/g, ""));
  const map = SAFE_REPLACEMENTS[lang];
  return cleaned
    .replace(FORBIDDEN_WORDS_RE, (word) => map[word.toLowerCase()] ?? "udhaar")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function sanitizeSuggestion(s: AiSuggestion, lang: Lang): AiSuggestion {
  return {
    label: sanitizeReply(s.label, lang),
    utterance: sanitizeReply(s.utterance, lang),
    kind: s.kind,
  };
}

function paiseToInputRupees(paise: number): string {
  const abs = Math.abs(Math.trunc(paise));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return frac === 0 ? String(whole) : `${whole}.${String(frac).padStart(2, "0")}`;
}

function pick<T>(lang: Lang, table: Record<Lang, T>): T {
  return table[lang];
}

// ---------- Suggestion Builders (Local Smart) ----------

function makePaymentSuggestion(name: string, balancePaise: number, lang: Lang): AiSuggestion {
  const inr = formatINR(balancePaise);
  const amt = paiseToInputRupees(balancePaise);
  return sanitizeSuggestion(
    {
      kind: "payment",
      label: pick(lang, {
        hi: `${name} से ${inr} जमा करो`,
        hinglish: `${name} se ${inr} jama karo`,
        en: `Collect ${inr} from ${name}`,
      }),
      utterance: pick(lang, {
        hi: `${name} ने ${amt} रुपये दिए`,
        hinglish: `${name} ne ${amt} rupaye diye`,
        en: `${name} paid ${amt} rupees`,
      }),
    },
    lang,
  );
}

function makeSaleSuggestion(customerName: string | null, itemName: string | null, lang: Lang): AiSuggestion {
  if (customerName && itemName) {
    return sanitizeSuggestion(
      {
        kind: "sale",
        label: pick(lang, {
          hi: `${customerName} को ${itemName} उधार लिखो`,
          hinglish: `${customerName} ko ${itemName} udhaar likho`,
          en: `Credit ${itemName} to ${customerName}`,
        }),
        utterance: pick(lang, {
          hi: `${customerName} को 1 किलो ${itemName} उधार`,
          hinglish: `${customerName} ko 1 kg ${itemName} udhaar`,
          en: `Credit sale 1 kg ${itemName} for ${customerName}`,
        }),
      },
      lang,
    );
  }
  if (customerName) {
    return sanitizeSuggestion(
      {
        kind: "sale",
        label: pick(lang, {
          hi: `${customerName} का नया बिल लिखो`,
          hinglish: `${customerName} ke liye naya bill likho`,
          en: `Record credit sale for ${customerName}`,
        }),
        utterance: pick(lang, {
          hi: `${customerName} को 1 किलो सामान उधार`,
          hinglish: `${customerName} ko 1 kg saman udhaar`,
          en: `Credit sale for ${customerName}`,
        }),
      },
      lang,
    );
  }
  if (itemName) {
    return sanitizeSuggestion(
      {
        kind: "sale",
        label: pick(lang, {
          hi: `${itemName} की नकद बिक्री लिखो`,
          hinglish: `${itemName} ki cash bikri likho`,
          en: `Record cash sale of ${itemName}`,
        }),
        utterance: pick(lang, {
          hi: `1 किलो ${itemName} कैश`,
          hinglish: `1 kg ${itemName} cash`,
          en: `Cash sale 1 kg ${itemName}`,
        }),
      },
      lang,
    );
  }
  return sanitizeSuggestion(
    {
      kind: "sale",
      label: pick(lang, {
        hi: "100 रुपये नकद बिक्री लिखो",
        hinglish: "100 rupaye cash bikri likho",
        en: "Record a 100 rupee cash sale",
      }),
      utterance: pick(lang, {
        hi: "100 रुपये कैश बिक्री",
        hinglish: "100 rupaye cash bikri",
        en: "Record 100 rupees cash sale",
      }),
    },
    lang,
  );
}

function makeCustomerSummaryAdvice(name: string, lang: Lang): AiSuggestion {
  return sanitizeSuggestion(
    {
      kind: "advice",
      label: pick(lang, {
        hi: `${name} का खाता बताओ`,
        hinglish: `${name} ka hisaab summary batao`,
        en: `Summarize ${name}'s khata`,
      }),
      utterance: pick(lang, {
        hi: `${name} का खाता सारांश बताओ`,
        hinglish: `${name} ka khata summary batao`,
        en: `Summarize ${name}`,
      }),
    },
    lang,
  );
}

function makeCustomerBalanceQuery(name: string, lang: Lang): AiSuggestion {
  return sanitizeSuggestion(
    {
      kind: "query",
      label: pick(lang, {
        hi: `${name} का बाकी बताओ`,
        hinglish: `${name} ka baaki batao`,
        en: `Check ${name}'s balance`,
      }),
      utterance: pick(lang, {
        hi: `${name} का कितना बाकी है?`,
        hinglish: `${name} ka kitna baaki hai`,
        en: `What is ${name}'s balance?`,
      }),
    },
    lang,
  );
}

function makeDailySalesQuery(lang: Lang): AiSuggestion {
  return sanitizeSuggestion(
    {
      kind: "query",
      label: pick(lang, {
        hi: "आज का कुल हिसाब बताओ",
        hinglish: "Aaj ka total hisaab batao",
        en: "Check today's sales total",
      }),
      utterance: pick(lang, {
        hi: "आज का कुल हिसाब बताओ",
        hinglish: "Aaj ka total kitna hua",
        en: "How are my sales today?",
      }),
    },
    lang,
  );
}

function makeOwedQuery(lang: Lang): AiSuggestion {
  return sanitizeSuggestion(
    {
      kind: "query",
      label: pick(lang, {
        hi: "मेरा सबसे ज़्यादा बाकी किस पर है?",
        hinglish: "Mera sabse zyada baaki kis par hai?",
        en: "Who owes me the most?",
      }),
      utterance: pick(lang, {
        hi: "मेरा सबसे ज़्यादा बाकी किस पर है?",
        hinglish: "Mera sabse zyada baaki kis par hai?",
        en: "Who owes me the most?",
      }),
    },
    lang,
  );
}

function makeFollowUpAdvice(lang: Lang, topName?: string): AiSuggestion {
  return sanitizeSuggestion(
    {
      kind: "advice",
      label: pick(lang, {
        hi: topName ? `${topName} से वसूली कैसे करूँ?` : "आज मुझे किससे वसूली करनी चाहिए?",
        hinglish: topName ? `${topName} se vasooli kaise karun?` : "Aaj mujhe kisse vasooli karni chahiye?",
        en: topName ? `How should I follow up with ${topName}?` : "Who should I follow up with today?",
      }),
      utterance: pick(lang, {
        hi: topName ? `${topName} से वसूली कैसे करूँ?` : "आज मुझे किससे वसूली करनी चाहिए?",
        hinglish: topName ? `${topName} se vasooli kaise karun?` : "Aaj mujhe kisse vasooli karni chahiye?",
        en: topName ? `How should I follow up with ${topName}?` : "Who should I follow up with today?",
      }),
    },
    lang,
  );
}

function dedupeAndCap(list: AiSuggestion[], max = 4): AiSuggestion[] {
  const seen = new Set<string>();
  const out: AiSuggestion[] = [];
  for (const s of list) {
    if (!s.label || !s.utterance) continue;
    const key = s.utterance.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= max) break;
  }
  return out;
}

/** Generates 3–4 screen-aware, personalized suggestions locally without network calls. */
export function buildLocalSuggestions(ctx: ScreenContext): AiSuggestion[] {
  const { lang, view, topOwed, items, activeCustomer, activeBill, pendingPrompt } = ctx;
  const item1 = items[0] ?? null;
  const item2 = items[1] ?? item1;
  const top1 = topOwed[0] ?? null;
  const top2 = topOwed[1] ?? top1;
  const out: AiSuggestion[] = [];

  if (pendingPrompt) {
    out.push(
      sanitizeSuggestion(
        {
          kind: "advice",
          label: pick(lang, {
            hi: "मेरा अधूरा सवाल बताओ",
            hinglish: "Mera pending sawal batao",
            en: "Check my pending confirmation",
          }),
          utterance: pick(lang, {
            hi: "अभी मुझे क्या पक्का करना बाकी है?",
            hinglish: "Abhi mujhe kya confirm karna hai?",
            en: "What do I need to confirm?",
          }),
        },
        lang,
      ),
    );
  }

  if (view === "customer" && activeCustomer) {
    if (activeCustomer.balancePaise > 0) {
      out.push(makePaymentSuggestion(activeCustomer.name, activeCustomer.balancePaise, lang));
    }
    out.push(makeSaleSuggestion(activeCustomer.name, item1, lang));
    out.push(makeCustomerSummaryAdvice(activeCustomer.name, lang));
    if (activeCustomer.balancePaise <= 0 && item2 && item2 !== item1) {
      out.push(makeSaleSuggestion(activeCustomer.name, item2, lang));
    }
    out.push(makeCustomerBalanceQuery(activeCustomer.name, lang));
    out.push(makeDailySalesQuery(lang));
    return dedupeAndCap(out, 4);
  }

  if (view === "bill" && activeBill) {
    out.push(
      sanitizeSuggestion(
        {
          kind: "advice",
          label: pick(lang, {
            hi: `बिल ${activeBill.number} बताओ`,
            hinglish: `Bill ${activeBill.number} batao`,
            en: `Summarize bill ${activeBill.number}`,
          }),
          utterance: pick(lang, {
            hi: `बिल ${activeBill.number} का सारांश बताओ`,
            hinglish: `Bill ${activeBill.number} ka summary batao`,
            en: `Summarize bill ${activeBill.number}`,
          }),
        },
        lang,
      ),
    );
    out.push(makeSaleSuggestion(top1?.name ?? null, item1, lang));
    if (top1) out.push(makePaymentSuggestion(top1.name, top1.balancePaise, lang));
    out.push(makeDailySalesQuery(lang));
    out.push(makeOwedQuery(lang));
    return dedupeAndCap(out, 4);
  }

  if (view === "khata") {
    if (top1) out.push(makePaymentSuggestion(top1.name, top1.balancePaise, lang));
    out.push(makeFollowUpAdvice(lang, top1?.name));
    out.push(makeSaleSuggestion(top2?.name ?? null, item1, lang));
    out.push(makeOwedQuery(lang));
    out.push(makeDailySalesQuery(lang));
    return dedupeAndCap(out, 4);
  }

  if (view === "today" || view === "bills") {
    out.push(makeDailySalesQuery(lang));
    if (top1) out.push(makePaymentSuggestion(top1.name, top1.balancePaise, lang));
    out.push(makeFollowUpAdvice(lang, top1?.name));
    out.push(makeSaleSuggestion(top1?.name ?? null, item1, lang));
    out.push(makeOwedQuery(lang));
    return dedupeAndCap(out, 4);
  }

  if (view === "setup") {
    out.push(
      sanitizeSuggestion(
        {
          kind: "advice",
          label: pick(lang, {
            hi: `मेरा ${ctx.shopName} सेटअप जाँचो`,
            hinglish: `Mera ${ctx.shopName} setup check karo`,
            en: `Check my ${ctx.shopName} setup`,
          }),
          utterance: pick(lang, {
            hi: "मेरी दुकान का सेटअप और सामान सूची बताओ",
            hinglish: "Meri dukaan ka setup aur items batao",
            en: "Check my shop setup and items",
          }),
        },
        lang,
      ),
    );
    out.push(makeSaleSuggestion(null, item1, lang));
    out.push(
      sanitizeSuggestion(
        {
          kind: "advice",
          label: pick(lang, {
            hi: "मेरे बिल में जीएसटी और एचएसएन कैसे लगेंगे?",
            hinglish: "Mere bill mein tax aur HSN kaise lagega?",
            en: "Check how my tax rates & HSN work",
          }),
          utterance: pick(lang, {
            hi: "बिल में जीएसटी रेट और एचएसएन कैसे लगते हैं?",
            hinglish: "Bill mein tax rate aur HSN kaise lagta hai?",
            en: "How do tax rates and HSN work?",
          }),
        },
        lang,
      ),
    );
    out.push(makeDailySalesQuery(lang));
    return dedupeAndCap(out, 4);
  }

  // "home", "talk", or any default view
  if (top1) {
    out.push(makePaymentSuggestion(top1.name, top1.balancePaise, lang));
    out.push(makeSaleSuggestion(top2?.name ?? top1.name, item1, lang));
  } else {
    out.push(makeSaleSuggestion(null, item1, lang));
    out.push(makeSaleSuggestion(null, item2, lang));
  }
  out.push(makeDailySalesQuery(lang));
  out.push(makeFollowUpAdvice(lang, top1?.name));
  out.push(makeOwedQuery(lang));
  return dedupeAndCap(out, 4);
}

// ---------- Offline Smart Q&A Engine ----------

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function findMentionedCustomer(
  questionLow: string,
  ctx: ScreenContext,
): { name: string; balancePaise: number; recentCount?: number } | null {
  const candidates: { name: string; balancePaise: number; recentCount?: number }[] = [
    ...(ctx.activeCustomer ? [ctx.activeCustomer] : []),
    ...ctx.topOwed,
  ];
  for (const cust of candidates) {
    const full = cust.name.toLowerCase();
    if (questionLow.includes(full)) return cust;
    const base = full.replace(/\s+(ji|जी)$/i, "").trim();
    if (base.length >= 3 && new RegExp(`\\b${escapeRegExp(base)}\\b`, "i").test(questionLow)) {
      return cust;
    }
  }
  return null;
}

function answerTaxQuestion(ctx: ScreenContext): string {
  const itemNote = ctx.items.length > 0
    ? pick(ctx.lang, {
        hi: `आपकी सूची में अभी ${ctx.items.slice(0, 6).join(", ")} हैं।`,
        hinglish: `Aapki list mein abhi ${ctx.items.slice(0, 6).join(", ")} hain.`,
        en: `Your current item table has: ${ctx.items.slice(0, 6).join(", ")}.`,
      })
    : "";
  return pick(ctx.lang, {
    hi: `लेखनी कभी अपने मन से टैक्स रेट या एचएसएन कोड नहीं लगाता। जीएसटी रेट और एचएसएन सिर्फ दुकान की सेटअप सामान सूची से ही लिए जाते हैं — अगर रेट खाली है तो बिल पर टैक्स सेट नहीं दिखता है। ${itemNote}`.trim(),
    hinglish: `Lekhni kabhi apni taraf se tax rate ya HSN code guess nahi karta. Tax rate aur HSN sirf aapki dukaan ki Setup item list se aate hain — rate blank ho to bill par "tax not set" dikhta hai. ${itemNote}`.trim(),
    en: `Lekhni never invents or guesses tax rates or HSN codes. GST rates and HSN come strictly from your shop's own item table in Setup — if a rate is blank, the bill shows "tax not set" and is not marked GST-ready. ${itemNote}`.trim(),
  });
}

function answerCustomerSummary(
  cust: { name: string; balancePaise: number; recentCount?: number },
  ctx: ScreenContext,
): string {
  const { lang } = ctx;
  const countTxt = cust.recentCount !== undefined
    ? pick(lang, {
        hi: `कुल ${cust.recentCount} एंट्री दर्ज हैं।`,
        hinglish: `Kul ${cust.recentCount} entries darj hain.`,
        en: `${cust.recentCount} ledger entries on record.`,
      })
    : "";

  if (cust.balancePaise > 0) {
    const bal = formatINR(cust.balancePaise);
    return pick(lang, {
      hi: `${cust.name} पर अभी ${bal} उधार बाकी है। ${countTxt} पेमेंट की याद दिलाना सही रहेगा।`.trim(),
      hinglish: `${cust.name} par abhi ${bal} udhaar baaki hai. ${countTxt} Payment reminder bhejna accha rahega.`.trim(),
      en: `${cust.name} currently owes ${bal}. ${countTxt} Following up for payment is recommended.`.trim(),
    });
  }
  if (cust.balancePaise < 0) {
    const adv = formatINR(Math.abs(cust.balancePaise));
    return pick(lang, {
      hi: `${cust.name} का ${adv} एडवांस जमा है, कोई उधार बाकी नहीं। ${countTxt}`.trim(),
      hinglish: `${cust.name} ka ${adv} advance jama hai (koi baaki nahi). ${countTxt}`.trim(),
      en: `${cust.name} has an advance credit of ${adv} (no balance due). ${countTxt}`.trim(),
    });
  }
  return pick(lang, {
    hi: `${cust.name} का हिसाब बराबर है (₹0 बाकी)। ${countTxt}`.trim(),
    hinglish: `${cust.name} ka hisaab barabar hai (₹0 baaki). ${countTxt}`.trim(),
    en: `${cust.name}'s account is settled (₹0 due). ${countTxt}`.trim(),
  });
}

const HI_BILL_STATUS: Record<string, string> = {
  issued: "जारी",
  cancelled: "रद्द",
};

const HI_VIEW_NAME: Record<string, string> = {
  home: "होम",
  talk: "बातचीत",
  khata: "खाता",
  customer: "ग्राहक",
  bills: "बिल सूची",
  bill: "बिल",
  today: "आज का हिसाब",
  setup: "सेटअप",
};

function answerBillSummary(ctx: ScreenContext): string {
  const { lang, activeBill } = ctx;
  if (!activeBill) return answerTodaySales(ctx);
  const amt = formatINR(activeBill.totalPaise);
  const statusHi = HI_BILL_STATUS[activeBill.status] ?? activeBill.status;
  return pick(lang, {
    hi: `बिल ${activeBill.number} की कुल रकम ${amt} है और स्थिति "${statusHi}" है। रद्द करने पर भी यह बिल नंबर रिकॉर्ड में सुरक्षित रहता है।`,
    hinglish: `Bill ${activeBill.number} ka total ${amt} hai aur status "${activeBill.status}" hai. Cancel karne par bhi bill number gapless record mein rehta hai.`,
    en: `Bill ${activeBill.number} totals ${amt} with status "${activeBill.status}". Even if cancelled, its gapless bill number stays in your history.`,
  });
}

function answerWhoOwes(ctx: ScreenContext): string {
  const { lang, topOwed } = ctx;
  if (topOwed.length === 0) {
    return pick(lang, {
      hi: "अभी किसी भी ग्राहक पर कोई उधार बाकी नहीं है (₹0 बाकी)।",
      hinglish: "Abhi kisi bhi customer par koi udhaar baaki nahi hai (₹0 baaki).",
      en: "Nobody currently owes anything (₹0 outstanding).",
    });
  }
  const top = topOwed[0];
  const totalOwedPaise = topOwed.reduce((sum, r) => sum + r.balancePaise, 0);
  const breakdown = topOwed
    .slice(0, 5)
    .map((r, i) => `${i + 1}) ${r.name}: ${formatINR(r.balancePaise)}`)
    .join(", ");
  return pick(lang, {
    hi: `सबसे ज्यादा उधार ${top.name} पर है (${formatINR(top.balancePaise)})। शीर्ष बकाया: ${breakdown}। कुल शीर्ष बकाया: ${formatINR(totalOwedPaise)}।`,
    hinglish: `Sabse zyada baaki ${top.name} par hai (${formatINR(top.balancePaise)}). Top baaki: ${breakdown}. Kul top baaki: ${formatINR(totalOwedPaise)}.`,
    en: `${top.name} owes you the most at ${formatINR(top.balancePaise)}. Top dues: ${breakdown}. Total across top dues: ${formatINR(totalOwedPaise)}.`,
  });
}

function answerTodaySales(ctx: ScreenContext): string {
  const { lang, shopName, todayNetPaise, todayCashPaise, todayCreditPaise, todayPaymentsPaise } = ctx;
  const net = formatINR(todayNetPaise);
  const cash = formatINR(todayCashPaise);
  const credit = formatINR(todayCreditPaise);
  const pay = formatINR(todayPaymentsPaise);

  const note = todayNetPaise === 0 && todayPaymentsPaise === 0
    ? pick(lang, {
        hi: "आज अभी कोई बिक्री दर्ज नहीं हुई है।",
        hinglish: "Aaj abhi koi bikri darj nahi hui hai.",
        en: "No sales have been recorded yet today.",
      })
    : todayCreditPaise > todayCashPaise
      ? pick(lang, {
          hi: "आज उधार बिक्री नकद से ज्यादा है — पुराने बाकी पर भी ध्यान दें।",
          hinglish: "Aaj udhaar bikri cash se zyada hai — purana baaki vasoolne par dhyan dein.",
          en: "Credit sales are higher than cash today — keep an eye on collections.",
        })
      : pick(lang, {
          hi: "आज नकद व भुगतान प्रवाह संतुलित दिख रहा है।",
          hinglish: "Aaj cash aur payment collection achha chal raha hai.",
          en: "Cash flow and collections look healthy today.",
        });

  return pick(lang, {
    hi: `${shopName} — आज की कुल बिक्री ${net} (नकद: ${cash}, उधार: ${credit}), पेमेंट मिला: ${pay}। ${note}`,
    hinglish: `${shopName} — Aaj ki kul bikri ${net} (Cash: ${cash}, Udhaar: ${credit}), payments mile: ${pay}. ${note}`,
    en: `${shopName} today: net sales ${net} (cash ${cash}, credit ${credit}), payments received ${pay}. ${note}`,
  });
}

function answerFollowUp(ctx: ScreenContext): string {
  const { lang, topOwed, activeCustomer, activeBill, pendingPrompt, todayCreditPaise, todayCashPaise, items } = ctx;
  const tips: string[] = [];

  if (pendingPrompt) {
    tips.push(
      pick(lang, {
        hi: `पहले लंबित पुष्टि पूरी करें: "${pendingPrompt}"`,
        hinglish: `Pehle pending sawal confirm karein: "${pendingPrompt}"`,
        en: `First resolve the pending confirmation: "${pendingPrompt}"`,
      }),
    );
  }
  if (activeCustomer && activeCustomer.balancePaise > 0) {
    tips.push(
      pick(lang, {
        hi: `${activeCustomer.name} से ${formatINR(activeCustomer.balancePaise)} के पेमेंट का फॉलो-अप करें।`,
        hinglish: `${activeCustomer.name} se ${formatINR(activeCustomer.balancePaise)} payment ke liye follow-up karein.`,
        en: `Follow up with ${activeCustomer.name} for ${formatINR(activeCustomer.balancePaise)} due.`,
      }),
    );
  } else if (topOwed.length > 0) {
    const topNames = topOwed
      .slice(0, 3)
      .map((r) => `${r.name} (${formatINR(r.balancePaise)})`)
      .join(", ");
    tips.push(
      pick(lang, {
        hi: `पेमेंट वसूली प्राथमिकता: ${topNames}।`,
        hinglish: `Payment follow-up priority: ${topNames}.`,
        en: `Prioritize collecting dues from: ${topNames}.`,
      }),
    );
  } else {
    tips.push(
      pick(lang, {
        hi: "अभी किसी पर उधार बाकी नहीं है।",
        hinglish: "Abhi kisi par udhaar baaki nahi hai.",
        en: "No customer dues are pending right now.",
      }),
    );
  }

  if (activeBill && activeBill.status === "issued") {
    tips.push(
      pick(lang, {
        hi: `बिल ${activeBill.number} (${formatINR(activeBill.totalPaise)}) ग्राहक को भेजें।`,
        hinglish: `Bill ${activeBill.number} (${formatINR(activeBill.totalPaise)}) WhatsApp/SMS se share karein.`,
        en: `Share bill ${activeBill.number} (${formatINR(activeBill.totalPaise)}) with the customer if not sent yet.`,
      }),
    );
  } else if (todayCreditPaise > todayCashPaise && todayCreditPaise > 0) {
    tips.push(
      pick(lang, {
        hi: `आज ${formatINR(todayCreditPaise)} उधार बिक्री हुई है; अगली बिक्री में यूपीआई या नकद विकल्प याद दिलाएं।`,
        hinglish: `Aaj ${formatINR(todayCreditPaise)} udhaar hua hai; agle bills mein UPI ya cash option yaad dilayein.`,
        en: `Credit sales today reached ${formatINR(todayCreditPaise)}; offer UPI or cash options on upcoming bills.`,
      }),
    );
  } else if (items.length === 0) {
    tips.push(
      pick(lang, {
        hi: "तेज़ बिलिंग के लिए सेटअप में अपने मुख्य सामान जोड़ें।",
        hinglish: "Tez billing ke liye Setup mein apni item list jodein.",
        en: "Add your core items in Setup for faster billing.",
      }),
    );
  }

  return tips.join(" ");
}

function answerItemsQuestion(ctx: ScreenContext): string {
  const { lang, items } = ctx;
  if (items.length === 0) {
    return pick(lang, {
      hi: "अभी सामान सूची खाली है। सेटअप में जाकर स्टार्टर पैक या फ़ाइल से सामान जोड़ सकते हैं।",
      hinglish: "Abhi item list khali hai. Setup mein jaakar starter pack ya CSV/JSON se items jod sakte hain.",
      en: "Your item list is currently empty. You can load the starter pack or upload items in Setup.",
    });
  }
  const preview = items.slice(0, 12).join(", ");
  const extra = items.length > 12 ? ` (+${items.length - 12})` : "";
  return pick(lang, {
    hi: `दुकान की सूची में ${items.length} सामान हैं: ${preview}${extra}।`,
    hinglish: `Dukaan ki list mein ${items.length} items hain: ${preview}${extra}.`,
    en: `You have ${items.length} items configured: ${preview}${extra}.`,
  });
}

function answerWriteGuard(questionLow: string, ctx: ScreenContext): string {
  if (/\bloan|karz|कर्ज|लेंडिंग|lend\b/i.test(questionLow)) {
    return pick(ctx.lang, {
      hi: "लेखनी सिर्फ दुकान की बिक्री, नकद और उधार खाते का हिसाब रखता है — हम उधार देने या फाइनेंसिंग की सुविधा नहीं देते।",
      hinglish: "Lekhni sirf dukaan ki bikri, cash aur udhaar khata track karta hai — hum kisi tarah ki financing ya udhaar dene ki seva nahi dete.",
      en: "Lekhni only tracks your shop's sales, payments, and customer credit ledger — we do not provide lending or financing.",
    });
  }
  return pick(ctx.lang, {
    hi: "सुरक्षा नियम के अनुसार कोई भी पैसे की एंट्री सीधे नहीं लिखी जाती। नीचे दिए सुझाव पर टैप करें या मुख्य बॉक्स में बोलें — \"हाँ\" बोलने के बाद ही खाते में दर्ज होगा।",
    hinglish: "Safety ke liye koi bhi paise ki entry bina aapki confirmation ke save nahi hoti. Neeche diye suggestion par tap karein ya command box mein likhein — 'Haan' bolne ke baad hi khata update hoga.",
    en: "For safety, money entries are never saved without your read-back confirmation. Tap a suggestion below or enter the command in the main box to confirm before saving.",
  });
}

function answerGeneralSnapshot(ctx: ScreenContext): string {
  const { lang, shopName, view, todayNetPaise, topOwed, activeCustomer, activeBill, items } = ctx;
  const viewHi = HI_VIEW_NAME[view] ?? view;
  const parts: string[] = [
    pick(lang, {
      hi: `${shopName} (${viewHi}) — आज की कुल बिक्री ${formatINR(todayNetPaise)}।`,
      hinglish: `${shopName} (${view}) — Aaj ki kul bikri ${formatINR(todayNetPaise)}.`,
      en: `${shopName} (${view}) — Today's net sales: ${formatINR(todayNetPaise)}.`,
    }),
  ];
  if (activeCustomer) {
    parts.push(answerCustomerSummary(activeCustomer, ctx));
  } else if (activeBill) {
    parts.push(answerBillSummary(ctx));
  } else if (topOwed[0]) {
    parts.push(
      pick(lang, {
        hi: `सबसे बड़ा बकाया: ${topOwed[0].name} (${formatINR(topOwed[0].balancePaise)})।`,
        hinglish: `Sabse bada baaki: ${topOwed[0].name} (${formatINR(topOwed[0].balancePaise)}).`,
        en: `Largest due: ${topOwed[0].name} (${formatINR(topOwed[0].balancePaise)}).`,
      }),
    );
  }
  if (items.length > 0 && !activeCustomer && !activeBill) {
    parts.push(
      pick(lang, {
        hi: `${items.length} सामान तैयार हैं।`,
        hinglish: `${items.length} items ready hain.`,
        en: `${items.length} items ready.`,
      }),
    );
  }
  return parts.join(" ");
}

/** Pure offline smart Q&A grounded strictly in ScreenContext. */
export function answerLocally(question: string, ctx: ScreenContext): AiAnswer {
  const q = question.trim();
  const low = q.toLowerCase();
  let rawText: string;

  if (!q) {
    rawText = answerGeneralSnapshot(ctx);
  } else if (/(?:\bgst\b|\btax\b|\bhsn\b|\bslab\b|टैक्स|जीएसटी|एचएसएन)/i.test(low)) {
    rawText = answerTaxQuestion(ctx);
  } else if (
    /\b(loans?|karz|lend|lending)\b|कर्ज/i.test(low) ||
    (!/^(?:how|what|why|kaise|kya|क्या|कैसे|क्यों)\b/i.test(low) &&
      /(?:\b(?:add|write|save|delete|remove|edit|record|likh|hatao)\b|लिख|जोड़|हटा|डाल).*(?:\d+|rupaye|rupees|रुपये|रुपए)/i.test(low))
  ) {
    rawText = answerWriteGuard(low, ctx);
  } else if (/pending|confirm|पक्का|लंबित/i.test(low) && ctx.pendingPrompt) {
    rawText = pick(ctx.lang, {
      hi: `अभी यह पुष्टि बाकी है: "${ctx.pendingPrompt}"`,
      hinglish: `Abhi yeh confirmation pending hai: "${ctx.pendingPrompt}"`,
      en: `Pending confirmation right now: "${ctx.pendingPrompt}"`,
    });
  } else {
    const mentioned = findMentionedCustomer(low, ctx);
    if (mentioned) {
      rawText = answerCustomerSummary(mentioned, ctx);
    } else if (/summarize|summary|this customer|customer|grahak|ग्राहक|सारांश/i.test(low) && ctx.activeCustomer) {
      rawText = answerCustomerSummary(ctx.activeCustomer, ctx);
    } else if (/this bill|bill|invoice|बिल/i.test(low) && ctx.activeBill) {
      rawText = answerBillSummary(ctx);
    } else if (/follow[\s-]?up|what should|suggest|advice|recommend|tip|kya karu|kisse|maangu|वसूली|माँग|सुझाव|फॉलो/i.test(low)) {
      rawText = answerFollowUp(ctx);
    } else if (/who owes|owe|owes|most|baaki|bakaya|udhaar|kiska|बाकी|उधार|किसका|बकाया|सबसे/i.test(low)) {
      rawText = answerWhoOwes(ctx);
    } else if (/today|sale|sales|total|bikri|hisaab|cash|credit|payment|aaj|आज|बिक्री|हिसाब|कुल/i.test(low)) {
      rawText = answerTodaySales(ctx);
    } else if (/item|items|stock|saman|menu|inventory|सामान|आइटम|सूची/i.test(low)) {
      rawText = answerItemsQuestion(ctx);
    } else {
      rawText = answerGeneralSnapshot(ctx);
    }
  }

  return {
    text: sanitizeReply(rawText, ctx.lang),
    source: "local",
    suggestions: buildLocalSuggestions(ctx),
  };
}

// ---------- LLM Prompting & Providers (Gemini / Ollama via native fetch) ----------

function describeContextForPrompt(ctx: ScreenContext): string {
  const topOwed = ctx.topOwed.length
    ? ctx.topOwed.map((r) => `${r.name} (${formatINR(r.balancePaise)})`).join(", ")
    : "none";
  const lines = [
    `Shop: ${ctx.shopName}`,
    `Screen/View: ${ctx.view}`,
    `Language: ${ctx.lang}`,
    `Today Net Sales: ${formatINR(ctx.todayNetPaise)}`,
    `Today Cash Sales: ${formatINR(ctx.todayCashPaise)}`,
    `Today Credit Sales: ${formatINR(ctx.todayCreditPaise)}`,
    `Today Payments Received: ${formatINR(ctx.todayPaymentsPaise)}`,
    `Top Owed Customers: ${topOwed}`,
    `Items (${ctx.items.length}): ${ctx.items.slice(0, 25).join(", ") || "none"}`,
    `Active Customer: ${ctx.activeCustomer ? `${ctx.activeCustomer.name} (balance ${formatINR(ctx.activeCustomer.balancePaise)}, entries ${ctx.activeCustomer.recentCount})` : "none"}`,
    `Active Bill: ${ctx.activeBill ? `${ctx.activeBill.number} (${formatINR(ctx.activeBill.totalPaise)}, ${ctx.activeBill.status})` : "none"}`,
    `Pending Prompt: ${ctx.pendingPrompt ?? "none"}`,
  ];
  if (ctx.recentTurns.length > 0) {
    lines.push("Recent Conversation (chronological, oldest to newest):");
    for (const t of ctx.recentTurns) lines.push(`- ${t.who}: ${t.text}`);
  }
  return lines.join("\n");
}

function buildSystemPrompt(ctx: ScreenContext): string {
  const langRule =
    ctx.lang === "hi"
      ? "LANGUAGE & TTS RULE: Respond ONLY in clean, natural Devanagari Hindi (हिन्दी देवनागरी लिपि में) written for clear Hindi Text-to-Speech. Never output Romanized Hindi, markdown symbols, or unnecessary English words."
      : ctx.lang === "en"
        ? "LANGUAGE RULE: Respond in simple, clear, concise Indian English without markdown clutter."
        : "LANGUAGE RULE: Respond in concise, natural Hindi or Hinglish (simple everyday kirana terms) without robotic repetition or markdown clutter.";

  return [
    "You are Lekhni's lightweight, thoughtful assistant for an Indian kirana shopkeeper.",
    langRule,
    "HARD RULES:",
    "1. Never mutate or claim to mutate the ledger. Money writes only happen after the shopkeeper confirms in the app.",
    "2. Never invent or guess GST tax rates or HSN codes. Tax rates and HSN come strictly from the shop's item table.",
    '3. Never use any of these forbidden words (case-insensitive): "submitted", "filed", "approved", "guaranteed", "loan".',
    "4. Ground every number, customer, item, and bill strictly in SCREEN CONTEXT below. Compare figures and recent conversation turns strictly in chronological order (oldest to newest), verify arithmetic accurately, and NEVER contradict or alter the exact ₹ figures in SCREEN CONTEXT.",
    '5. Reply directly in 1–3 concise sentences and STOP. NEVER repeat yourself or end with robotic filler/closing questions such as "kya aapne kisi ko bata diya?", "क्या आपने किसी को बता दिया?", "kya main aur kuch madad kar sakta hoon?", "क्या मैं और कोई मदद कर सकता हूँ?", or "Is there anything else I can help with?".',
    "",
    "SCREEN CONTEXT:",
    describeContextForPrompt(ctx),
  ].join("\n");
}

async function fetchJsonWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<unknown> {
  if (typeof fetch !== "function") return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini(
  systemPrompt: string,
  userPrompt: string,
  config: AiConfig,
  jsonMode: boolean,
): Promise<string | null> {
  const apiKey = config.apiKey?.trim();
  if (!apiKey) return null;
  const model = config.model?.trim() || DEFAULT_GEMINI_MODEL;
  const baseUrl = (config.baseUrl?.trim() || DEFAULT_GEMINI_BASE_URL).replace(/\/+$/, "");
  const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
  const thinkingBudget = config.thinkingBudget ?? DEFAULT_GEMINI_THINKING_BUDGET;

  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents: [{ role: "user", parts: [{ text: userPrompt }] }],
    generationConfig: {
      temperature: jsonMode ? 0.3 : 0.4,
      thinkingConfig: { thinkingBudget },
      ...(jsonMode ? { responseMimeType: "application/json" } : {}),
    },
  };

  const data = await fetchJsonWithTimeout(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify(body),
  });

  if (!data || typeof data !== "object") return null;
  const parts = (data as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> })
    .candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return null;

  const text = parts
    .filter((p) => p && p.thought !== true && typeof p.text === "string")
    .map((p) => p.text as string)
    .join("\n")
    .trim();
  return text || null;
}

let ollamaBackoffUntil = 0;

async function callOllama(
  systemPrompt: string,
  userPrompt: string,
  config: AiConfig,
  jsonMode: boolean,
): Promise<string | null> {
  const inBrowser = typeof window !== "undefined" && typeof window.location !== "undefined";
  if (inBrowser && Date.now() < ollamaBackoffUntil) return null;

  const model = config.model?.trim() || DEFAULT_OLLAMA_MODEL;
  const base = (config.baseUrl?.trim() || DEFAULT_OLLAMA_BASE_URL).replace(/\/+$/, "");
  const isHttpsPage = inBrowser && window.location.protocol === "https:";
  // On HTTPS origins (e.g. Cloudflare Workers), route through the local PNA-enabled proxy on :5055 first so Chrome doesn't hit Ollama's 403 CORS preflight.
  const url = isHttpsPage && (base.includes("127.0.0.1:11434") || base.includes("localhost:11434"))
    ? "http://127.0.0.1:5055/ollama/api/chat"
    : (base.endsWith("/api/chat") ? base : `${base}/api/chat`);

  const body = {
    model,
    stream: false,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    ...(jsonMode ? { format: "json" } : {}),
    options: { temperature: 0.25, repeat_penalty: 1.25 },
  };

  const data = await fetchJsonWithTimeout(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!data || typeof data !== "object") {
    if (inBrowser) ollamaBackoffUntil = Date.now() + 60_000;
    return null;
  }
  const raw =
    (data as { message?: { content?: string }; response?: string }).message?.content ??
    (data as { response?: string }).response;
  if (typeof raw !== "string") return null;
  const cleaned = stripThinkTags(raw);
  return cleaned || null;
}

async function invokeProvider(
  systemPrompt: string,
  userPrompt: string,
  config: AiConfig | undefined,
  jsonMode: boolean,
): Promise<string | null> {
  if (!config || config.provider === "local-smart") return null;
  if (config.provider === "gemini") return callGemini(systemPrompt, userPrompt, config, jsonMode);
  if (config.provider === "ollama") return callOllama(systemPrompt, userPrompt, config, jsonMode);
  return null;
}

function parseSuggestionsJson(raw: string, lang: Lang): AiSuggestion[] {
  const unfenced = stripThinkTags(raw)
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(unfenced);
  } catch {
    const start = unfenced.indexOf("[");
    const end = unfenced.lastIndexOf("]");
    if (start < 0 || end <= start) return [];
    try {
      parsed = JSON.parse(unfenced.slice(start, end + 1));
    } catch {
      return [];
    }
  }

  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object" && Array.isArray((parsed as { suggestions?: unknown }).suggestions)
      ? (parsed as { suggestions: unknown[] }).suggestions
      : [];

  const valid: AiSuggestion[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const label = typeof obj.label === "string" ? obj.label.trim() : "";
    const utterance = typeof obj.utterance === "string" ? obj.utterance.trim() : "";
    const kind = typeof obj.kind === "string" && VALID_KINDS.has(obj.kind as AiSuggestion["kind"])
      ? (obj.kind as AiSuggestion["kind"])
      : "advice";
    if (!label || !utterance) continue;
    valid.push(sanitizeSuggestion({ label, utterance, kind }, lang));
  }
  return dedupeAndCap(valid, 4);
}

// ---------- Public API ----------

/**
 * Generates 3–4 personalized, screen-aware suggestions in `ctx.lang`.
 * Uses Gemini / Ollama when configured, with instant offline smart fallback (`local-smart`).
 */
export async function generateSuggestions(
  ctx: ScreenContext,
  config?: AiConfig,
): Promise<AiSuggestion[]> {
  const fallback = buildLocalSuggestions(ctx);
  if (!config || config.provider === "local-smart") return fallback;
  if (config.provider === "gemini" && !config.apiKey?.trim()) return fallback;

  const systemPrompt = buildSystemPrompt(ctx);
  const userPrompt = [
    `Generate 3 or 4 personalized, screen-aware suggestions for the "${ctx.view}" screen in language "${ctx.lang}".`,
    "FIRST-PERSON SHOPKEEPER VOICE (MANDATORY):",
    '- Write every label and utterance as a FIRST-PERSON prompt/command that the shopkeeper would SAY directly to Lekhni (e.g. "शर्मा जी से 180 रुपये जमा करो", "आज का कुल हिसाब बताओ", "मेरा सबसे ज़्यादा बाकी किस पर है?").',
    '- NEVER write second-person advice or tips addressed to the shopkeeper (never "You should...", "आप... करें", or "Follow up with...").',
    "- Weave concrete customer names, exact ₹ balances, items, and the active view from SCREEN CONTEXT across distinct angles (payment, sale, query, summary).",
    'Return ONLY a JSON array of objects with exact shape: [{"label": string, "utterance": string, "kind": "sale" | "payment" | "query" | "advice"}].',
  ].join("\n");

  const raw = await invokeProvider(systemPrompt, userPrompt, config, true);
  if (!raw) return fallback;

  const parsed = parseSuggestionsJson(raw, ctx.lang);
  if (parsed.length === 0) return fallback;
  if (parsed.length >= 3) return parsed.slice(0, 4);

  return dedupeAndCap([...parsed, ...fallback], 4);
}

/**
 * Answers an open-ended shopkeeper question using full `ScreenContext`.
 * Uses Gemini (with thinkingConfig) or local Ollama when configured, falling back seamlessly to `local-smart`.
 */
export async function askAssistant(
  question: string,
  ctx: ScreenContext,
  config?: AiConfig,
): Promise<AiAnswer> {
  const cleanQuestion = question.trim();
  if (!cleanQuestion || !config || config.provider === "local-smart") {
    return answerLocally(cleanQuestion, ctx);
  }
  if (config.provider === "gemini" && !config.apiKey?.trim()) {
    return answerLocally(cleanQuestion, ctx);
  }

  const systemPrompt = buildSystemPrompt(ctx);
  const raw = await invokeProvider(systemPrompt, cleanQuestion, config, false);
  if (!raw) return answerLocally(cleanQuestion, ctx);

  const sanitized = sanitizeReply(raw, ctx.lang);
  if (!sanitized) return answerLocally(cleanQuestion, ctx);

  return {
    text: sanitized,
    source: "llm",
    suggestions: buildLocalSuggestions(ctx),
  };
}
