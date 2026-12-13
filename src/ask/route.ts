// K20 §3. Deterministic router: keyword rules for Hindi (Devanagari), Hinglish and English. It never guesses a
// customer, item or amount. A name it cannot match becomes a plan with that text, and the executor asks or says no khata.
import { findItem, matchCustomers } from "../engine/resolve";
import type { Customer, Item } from "../engine/types";
import type { QueryPlan } from "./plan";
import type { RangeName } from "./range";

export type Route =
  | { kind: "plan"; plan: QueryPlan }
  | { kind: "clarify"; reason: "range" | "no_match" }
  | { kind: "not_a_query" }
  | { kind: "none" };

const set = (s: string) => new Set(s.split(" "));
const OWED = set("baaki bakaya owe owes owed outstanding due balance बाकी बकाया");
const CREDIT = set("udhaar udhar credit उधार उधारी");
const SALES = set("bikri bika bechi becha bechne sales sale sell sold बिक्री बेचा बेची बिका");
const PAY = set("payment payments paid aaya aaye aayi vasooli vasool wapas vapas jama collection collected mila mile mili deta dete deti vasul वसूली आया आए आई जमा मिला वापस देता देते");
const WHO = set("kaun kisne kis kin kiske kiska kiski who कौन किसने किसका किसकी किसके");
const TOP = set("sabse top most सबसे");
const HIST = set("history hisaab hisab khata lenden transactions खाता हिसाब लेनदेन");
const OVERDUE = set("overdue purana purane purani puraane puraana पुराना पुराने");
const CASH = set("cash nakad नकद");
const BILL = set("bill invoice बिल");
const BILL_LEAD = set("no number nambar नंबर #");
const WRITE = set("do dein likho likh banao karo lo add record dal daalo bhejo दो लिखो बनाओ करो लो डालो दर्ज जोड़ो");
const WRITE_AFTER_NUMBER = set("diya diye liya liye lekar kiya kiye दिया दिए लिया लिए किया किए");
const WEEK = set("hafte hafta hafton week हफ्ते हफ़्ते हफ्ता हफ़्ता सप्ताह");
const MONTH = set("mahine mahina month महीने महीना");
const LAST = set("pichle pichla pichhle pichhla last पिछले पिछला पिछली");
const TODAY = set("aaj today आज");
const YESTERDAY = set("kal yesterday कल");
const NUM_WORDS = set("sau hazar hazaar सौ हज़ार हजार");
// Words that carry no customer or item name: the query vocabulary and common function words.
const FILLER = set(
  "ka ki ke ko se me mein men ne hai hain hua hui kya kitna kitne kitni kitna thi the tha ye yeh wo woh is iss us par pe aur " +
  "ek in kab batao bata bataiye batayein dikhao dikha dikhaiye dikhaye ji wale wala wali sabka sabke sabki sab " +
  "kuch kaise kaisa kaisi mujhe hamari hamara meri mera dukaan dukan shop din dinon " +
  "gaya gaye gayi raha rahi rahe hona hoga hogi " +
  "paise paisa rupaye rupay rupee rs rupees " +
  "how much many what the is of in on at this for total list all we you did i my our do does please number no " +
  "कुल का की के को से में ने है हैं क्या कितना कितने कितनी ज़्यादा ज्यादा बताओ बताइए दिखाओ दिखाइए इस किस दिन वाले वाला वाली " +
  "सब सबका सबके सबकी हमारी हमारा मेरी मेरा कुछ कैसे हुई हुए थी था गया गई गए पैसा पैसे रुपये रुपया",
);

const STOP = new Set([...OWED, ...CREDIT, ...SALES, ...PAY, ...WHO, ...TOP, ...HIST, ...OVERDUE, ...CASH, ...BILL, ...WEEK, ...MONTH, ...LAST, ...TODAY, ...YESTERDAY, ...FILLER, ...NUM_WORDS, ...WRITE, ...WRITE_AFTER_NUMBER, ...BILL_LEAD, "balance"]);

const NOT_A_QUERY: Route = { kind: "not_a_query" };
const plan = (p: QueryPlan): Route => ({ kind: "plan", plan: p });
const CLARIFY_RANGE: Route = { kind: "clarify", reason: "range" };

export function tokens(question: string): string[] {
  return question.normalize("NFC").toLowerCase().split(/[\s?!,.;:"'()।]+/).filter((x) => x !== "");
}

/** Runs of consecutive non-filler words, the candidates for a customer or item name. */
function runs(t: string[]): string[] {
  const out: string[] = [];
  let cur: string[] = [];
  for (const w of t) {
    if (STOP.has(w)) {
      if (cur.length) out.push(cur.join(" "));
      cur = [];
    } else cur.push(w);
  }
  if (cur.length) out.push(cur.join(" "));
  return out;
}

function rangeOf(t: string[]): RangeName | null {
  const last = t.some((w) => LAST.has(w));
  if (t.some((w) => WEEK.has(w))) return last ? "last_week" : "this_week";
  if (t.some((w) => MONTH.has(w))) return last ? "last_month" : "this_month";
  if (t.some((w) => TODAY.has(w))) return "today";
  if (t.some((w) => YESTERDAY.has(w))) return "yesterday";
  return null;
}

/** A bill number after "bill": "KH/2026-27/0012", "#0012", or digits after "no"/"number". */
function billNumber(t: string[]): string | null {
  const i = t.findIndex((w) => BILL.has(w));
  if (i < 0) return null;
  let j = i + 1;
  const lead = j < t.length && BILL_LEAD.has(t[j]);
  if (lead) j += 1;
  const c = (t[j] ?? "").replace(/^#/, "");
  if (!/\d/.test(c)) return null;
  return lead || /[/-]/.test(c) || /^\d{3,}$/.test(c) ? c : null;
}

const hasNumber = (t: string[]) => t.some((w) => /\d/.test(w) || NUM_WORDS.has(w));

/** Routes a question to a plan, to "not a query" (a write), or to "none" (the model may try). Pure. */
export function route(question: string, customers: Customer[], items: Item[]): Route {
  const t = tokens(question);
  const has = (s: Set<string>) => t.some((w) => s.has(w));
  if (has(WRITE) || (hasNumber(t) && has(WRITE_AFTER_NUMBER))) return NOT_A_QUERY;

  const bill = billNumber(t);
  if (bill !== null) return plan({ q: "bill_lookup", number: bill });

  const range = rangeOf(t);
  const owed = has(OWED);
  const sales = has(SALES);
  const pay = has(PAY);
  const credit = has(CREDIT);
  const who = has(WHO);
  const top = has(TOP);
  const hist = has(HIST);
  const names = runs(t);
  const customerRun = names.find((r) => matchCustomers(customers, r).length > 0) ?? null;
  const itemRun = names.find((r) => findItem(items, r) !== null) ?? null;
  const unknownRun = names.find((r) => matchCustomers(customers, r).length === 0 && findItem(items, r) === null) ?? null;

  if (has(OVERDUE) && customerRun === null) return plan({ q: "overdue_list" });

  if (top) {
    if (owed || (credit && !sales && !pay && range === null)) return plan({ q: "owed_list" });
    if (sales || pay || who) {
      if (range === null) return CLARIFY_RANGE;
      return plan({ q: "top_customers", range, by: sales ? "sales" : "payments" });
    }
  }

  if (customerRun !== null) {
    if (hist || range !== null) {
      return plan(range === null ? { q: "customer_history", customer: customerRun } : { q: "customer_history", customer: customerRun, range });
    }
    return plan({ q: "balance", customer: customerRun });
  }

  if (itemRun !== null && (sales || credit || pay || range !== null)) {
    if (range === null) return CLARIFY_RANGE;
    return plan({ q: "item_sales", item: itemRun, range });
  }

  if ((sales || credit || pay) && unknownRun !== null) return { kind: "clarify", reason: "no_match" };

  if (owed) {
    if (unknownRun !== null && !who) return plan({ q: "balance", customer: unknownRun });
    return plan({ q: "owed_list" });
  }

  if (credit && !sales && !pay && range === null) return plan({ q: "owed_list" });

  if (sales || credit) {
    if (range === null) return CLARIFY_RANGE;
    const kind = has(CASH) ? "cash" : credit && !sales ? "credit" : "all";
    return plan({ q: "sales_total", range, kind });
  }

  if (pay) {
    if (range === null) return CLARIFY_RANGE;
    return plan({ q: "payments_total", range });
  }

  return { kind: "none" };
}
