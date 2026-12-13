// Pure accountant-style spoken summaries for every Lekhni screen (hi, hinglish, en)
// and open-ended screen-question intent detection. No DOM, no clock, no network.
import { buildBriefing, renderBriefing } from "../briefing/briefing";
import { formatINR } from "../domain/money";
import type { Lang, Session } from "../engine/types";
import { balance } from "../ledger/ledger";
import type { Bill } from "../ledger/types";
import { daysSinceLastPayment } from "./customerRules";
import { daySummary, hasTaxNotSet, owedRows, regimeOf, type Profile } from "./state";

export type ScreenView =
  | { name: "home" | "talk" | "khata" | "bills" | "today" | "setup" }
  | { name: "customer" | "bill"; id: string };

export type ScreenQuestionTarget = "khata" | "bills" | "today" | "setup";

export interface AccountantSummaryInput {
  session: Session;
  profile: Profile | null;
  view: ScreenView;
  nowIso: string;
  dayKey: string;
  lastReply?: string | null;
}

function pct(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part * 100) / total);
}

function customerNameMap(session: Session): Map<string, string> {
  return new Map(session.customers.map((c) => [c.id, c.name]));
}

function summarizeKhata(session: Session, nowIso: string): string {
  const lang = session.lang;
  const rows = owedRows(session, null);
  if (rows.length === 0) {
    const advanceCount = session.customers.filter((c) => balance(session.ledger, c.id) < 0).length;
    if (lang === "hi") {
      const adv = advanceCount > 0 ? ` (${advanceCount} ग्राहकों का एडवांस जमा है।)` : "";
      return `अभी आपके ${session.customers.length} ग्राहकों पर कोई उधार बाकी नहीं है।${adv} सभी खाते साफ़ हैं, अब आप नई बिक्री या बिल दर्ज कर सकते हैं।`;
    }
    if (lang === "hinglish") {
      const adv = advanceCount > 0 ? ` (${advanceCount} ka advance jama hai.)` : "";
      return `Abhi aapke ${session.customers.length} grahakon par koi udhaar baaki nahi hai.${adv} Sabhi khate settled hain, ab aap aaram se nayi bikri ya bill record kar sakte hain.`;
    }
    const adv = advanceCount > 0 ? ` (${advanceCount} hold an advance.)` : "";
    return `There is no udhaar due right now across your ${session.customers.length} customers.${adv} All khatas are settled, so you can focus on recording new sales and bills.`;
  }

  const totalDue = rows.reduce((sum, r) => sum + r.balance, 0);
  const dueCount = rows.length;
  const top = rows[0];
  const topShare = pct(top.balance, totalDue);

  let longest: { name: string; days: number } | null = null;
  let firstNeverPaid: string | null = null;
  for (const r of rows) {
    const days = daysSinceLastPayment(session.ledger.entries, r.customer.id, nowIso);
    if (days === null) {
      if (firstNeverPaid === null) firstNeverPaid = r.customer.name;
      continue;
    }
    if (longest === null || days > longest.days) {
      longest = { name: r.customer.name, days };
    }
  }

  const totalStr = formatINR(totalDue);
  const topStr = formatINR(top.balance);

  if (lang === "hi") {
    const s1 = `कुल उधार ${dueCount} ग्राहकों पर ${totalStr} बाकी है।`;
    const s2 = topShare > 40
      ? `सबसे बड़ा बकाया ${top.customer.name} का ${topStr} (${topShare}% हिस्सा) है — वसूली के लिए यह आपकी पहली प्राथमिकता है।`
      : `सबसे बड़ा बकाया ${top.customer.name} का ${topStr} (${topShare}% हिस्सा) है, यानी उधार कई ग्राहकों में बंटा हुआ है।`;
    const s3 = longest !== null
      ? `सबसे लंबे समय से ${longest.name} का भुगतान रुका है (${longest.days} दिन से कोई पेमेंट नहीं); उन्हें रिमाइंडर भेजें या भुगतान मिलते ही दर्ज करें।`
      : `${firstNeverPaid ?? top.customer.name} से अभी तक कोई भुगतान दर्ज नहीं हुआ है; उन्हें रिमाइंडर भेजें और रकम आते ही एंट्री करें।`;
    return `${s1} ${s2} ${s3}`;
  }

  if (lang === "hinglish") {
    const grahak = dueCount === 1 ? "grahak" : "grahakon";
    const s1 = `Kul udhaar ${dueCount} ${grahak} par ${totalStr} baaki hai.`;
    const s2 = topShare > 40
      ? `Sabse bada bakiya ${top.customer.name} ka ${topStr} (${topShare}% hissa) hai — vasooli ke liye ye aapki top priority hain.`
      : `Sabse bada bakiya ${top.customer.name} ka ${topStr} (${topShare}% hissa) hai, yaani udhaar kaafi banta hua hai.`;
    const s3 = longest !== null
      ? `Sabse zyada samay se ${longest.name} ka payment ruka hai (${longest.days} din se koi payment nahi); unhe reminder bhejein ya payment milte hi record karein.`
      : `${firstNeverPaid ?? top.customer.name} se abhi tak koi payment record nahi hua hai; unhe reminder bhejein aur rakam aate hi entry karein.`;
    return `${s1} ${s2} ${s3}`;
  }

  const custWord = dueCount === 1 ? "customer" : "customers";
  const s1 = `Total udhaar is ${totalStr} across ${dueCount} ${custWord}.`;
  const s2 = topShare > 40
    ? `${top.customer.name} alone holds ${topStr} (${topShare}% of total udhaar), making them your top collection priority.`
    : `Your largest balance is ${top.customer.name} at ${topStr} (${topShare}% of total udhaar), so dues are fairly spread out.`;
  const s3 = longest !== null
    ? `${longest.name} has gone the longest without a payment (${longest.days} ${longest.days === 1 ? "day" : "days"}); follow up with a reminder or record a payment once collected.`
    : `No payment has been recorded yet for ${firstNeverPaid ?? top.customer.name}; send a reminder and record the payment as soon as it arrives.`;
  return `${s1} ${s2} ${s3}`;
}

function summarizeCustomer(session: Session, customerId: string, nowIso: string): string {
  const lang = session.lang;
  const customer = session.customers.find((c) => c.id === customerId);
  if (!customer) {
    if (lang === "hi") return "यह ग्राहक खाते में नहीं मिला। खाता स्क्रीन खोलकर सही ग्राहक चुनें या नया खाता बनाएं।";
    if (lang === "hinglish") return "Ye customer khate mein nahi mila. Khata screen kholkar sahi customer chunein ya naya khata banayein.";
    return "This customer was not found in your khata. Open the Khata screen to pick a customer or create a new account.";
  }

  const bal = balance(session.ledger, customer.id);
  const days = daysSinceLastPayment(session.ledger.entries, customer.id, nowIso);
  const entryCount = session.ledger.entries.filter((e) => e.customerId === customer.id).length;

  if (lang === "hi") {
    const s1 = bal > 0
      ? `${customer.name} के खाते में ${entryCount} प्रविष्टियों के साथ ${formatINR(bal)} उधार बाकी है।`
      : bal < 0
        ? `${customer.name} का ${entryCount} प्रविष्टियों के साथ ${formatINR(Math.abs(bal))} एडवांस जमा है।`
        : `${customer.name} का खाता ₹0 बाकी के साथ साफ़ है (कुल ${entryCount} प्रविष्टियाँ)।`;
    const s2 = days === null
      ? "अभी तक कोई भुगतान दर्ज नहीं हुआ है।"
      : days === 0
        ? "उनका आखिरी भुगतान आज ही दर्ज हुआ है।"
        : `उनके आखिरी भुगतान को ${days} दिन हो चुके हैं।`;
    const s3 = bal > 0 && (days === null || days >= 7)
      ? "उन्हें भुगतान का रिमाइंडर भेजें, या यदि उन्होंने नकद या UPI से पैसे दिए हैं तो पेमेंट दर्ज करें।"
      : bal > 0
        ? "यह हाल ही का उधार है — अगली बार भुगतान मिलते ही खाते में दर्ज कर दें।"
        : bal < 0
          ? "आप उनके लिए नया बिल बना सकते हैं; यह एडवांस अगली उधार बिक्री में अपने आप समायोजित हो जाएगा।"
          : "उनका हिसाब बिल्कुल साफ़ है — आप कभी भी नया नकद या उधार बिल बना सकते हैं।";
    return `${s1} ${s2} ${s3}`;
  }

  if (lang === "hinglish") {
    const entryWord = entryCount === 1 ? "entry" : "entries";
    const s1 = bal > 0
      ? `${customer.name} ke khate mein ${entryCount} ${entryWord} ke saath ${formatINR(bal)} udhaar baaki hai.`
      : bal < 0
        ? `${customer.name} ka ${entryCount} ${entryWord} ke saath ${formatINR(Math.abs(bal))} advance jama hai.`
        : `${customer.name} ka khata ₹0 baaki ke saath settled hai (kul ${entryCount} ${entryWord}).`;
    const s2 = days === null
      ? "Abhi tak koi payment record nahi hua hai."
      : days === 0
        ? "Unka aakhri payment aaj hi record hua hai."
        : `Unke aakhri payment ko ${days} din ho chuke hain.`;
    const s3 = bal > 0 && (days === null || days >= 7)
      ? "Ab unhe ek payment reminder bhejein, ya agar unhone cash ya UPI diya ho to payment record karein."
      : bal > 0
        ? "Ye haal hi ka udhaar hai — agli baar payment milte hi khate mein likh dein."
        : bal < 0
          ? "Aap unke liye naya bill bana sakte hain; ye advance agli udhaar bikri mein adjust ho jayega."
          : "Unka hisaab bilkul saaf hai — aap kabhi bhi naya cash ya udhaar bill bana sakte hain.";
    return `${s1} ${s2} ${s3}`;
  }

  const entryWord = entryCount === 1 ? "entry" : "entries";
  const s1 = bal > 0
    ? `${customer.name} has ${formatINR(bal)} udhaar due across ${entryCount} ${entryWord}.`
    : bal < 0
      ? `${customer.name} holds an advance of ${formatINR(Math.abs(bal))} across ${entryCount} ${entryWord}.`
      : `${customer.name}'s khata is settled with ₹0 due across ${entryCount} ${entryWord}.`;
  const s2 = days === null
    ? "No payment has been recorded yet."
    : days === 0
      ? "Their last payment was recorded today."
      : `It has been ${days} ${days === 1 ? "day" : "days"} since their last payment.`;
  const s3 = bal > 0 && (days === null || days >= 7)
    ? "Send a polite payment reminder, or record a payment if they have paid in cash or UPI."
    : bal > 0
      ? "Keep an eye on this recent balance and record the payment once it arrives."
      : bal < 0
        ? "They are ready for a new bill, and this advance will adjust against their next credit sale."
        : "Their account is settled and ready for a new cash or credit bill anytime.";
  return `${s1} ${s2} ${s3}`;
}

function summarizeBills(session: Session): string {
  const lang = session.lang;
  const bills = session.ledger.bills;
  if (bills.length === 0) {
    if (lang === "hi") return "अभी तक कोई बिल नहीं बना है। पहला बिल बनाने के लिए कोई बिक्री बोलकर या लिखकर दर्ज करें।";
    if (lang === "hinglish") return "Abhi tak koi bill nahi bana hai. Pehla bill banane ke liye koi bikri bolkar ya likhkar record karein.";
    return "No bills have been recorded yet. Say or type a sale to create your first bill.";
  }

  const issued = bills.filter((b) => b.status === "issued");
  const cancelledCount = bills.length - issued.length;
  const totalValue = issued.reduce((s, b) => s + b.totalPaise, 0);
  const regime = regimeOf(session.shop.taxStatus);
  const taxNotSetCount = regime === "regular" ? issued.filter((b) => hasTaxNotSet(b, regime)).length : 0;
  const latest = bills[bills.length - 1];
  const names = customerNameMap(session);
  const latestCustomer = latest.customerId ? (names.get(latest.customerId) ?? "Customer") : null;

  if (lang === "hi") {
    const s1 = `कुल ${bills.length} बिल हैं, जिनमें जारी बिलों का कुल मूल्य ${formatINR(totalValue)} है।`;
    const parts: string[] = [];
    if (regime === "regular" && taxNotSetCount > 0) parts.push(`${taxNotSetCount} बिलों में टैक्स सेट नहीं है`);
    if (cancelledCount > 0) parts.push(`${cancelledCount} बिल रद्द हैं (बिल नंबर सुरक्षित हैं)`);
    const s2 = parts.length > 0
      ? `${parts.join(" और ")}।`
      : regime === "regular"
        ? "सभी जारी बिलों में टैक्स दर सेट है और कोई बिल रद्द नहीं है।"
        : "सभी बिल सक्रिय हैं और कोई भी बिल रद्द नहीं हुआ है।";
    const who = latestCustomer ?? "नकद (Cash)";
    const cancelNote = latest.status === "cancelled" ? " (रद्द)" : "";
    const s3 = `सबसे नया बिल ${latest.number} है — ${who} के लिए ${formatINR(latest.totalPaise)} का${cancelNote}।`;
    return `${s1} ${s2} ${s3}`;
  }

  if (lang === "hinglish") {
    const billWord = bills.length === 1 ? "bill" : "bills";
    const s1 = `Kul ${bills.length} ${billWord} hain, jinmein issued bills ki kul keemat ${formatINR(totalValue)} hai.`;
    const parts: string[] = [];
    if (regime === "regular" && taxNotSetCount > 0) {
      parts.push(`${taxNotSetCount} issued ${taxNotSetCount === 1 ? "bill mein" : "bills mein"} tax set nahi hai`);
    }
    if (cancelledCount > 0) {
      parts.push(`${cancelledCount} ${cancelledCount === 1 ? "bill cancel hai" : "bills cancel hain"} (bill numbers surakshit hain)`);
    }
    const s2 = parts.length > 0
      ? `${parts.join(" aur ")}.`
      : regime === "regular"
        ? "Sabhi issued bills mein tax rate set hai aur koi bill cancel nahi hai."
        : "Sabhi bills active hain aur koi bill cancel nahi hua hai.";
    const who = latestCustomer ?? "Cash";
    const cancelNote = latest.status === "cancelled" ? " (cancelled)" : "";
    const s3 = `Sabse naya bill ${latest.number} hai — ${who} ke liye ${formatINR(latest.totalPaise)} ka${cancelNote}.`;
    return `${s1} ${s2} ${s3}`;
  }

  const billWord = bills.length === 1 ? "bill" : "bills";
  const s1 = `You have ${bills.length} ${billWord} totaling ${formatINR(totalValue)} in issued billing.`;
  const parts: string[] = [];
  if (regime === "regular" && taxNotSetCount > 0) {
    parts.push(`${taxNotSetCount} issued ${taxNotSetCount === 1 ? "bill has" : "bills have"} tax not set`);
  }
  if (cancelledCount > 0) {
    parts.push(`${cancelledCount} ${cancelledCount === 1 ? "bill is" : "bills are"} cancelled (bill numbers preserved)`);
  }
  const s2 = parts.length > 0
    ? `${parts.join(" and ")}.`
    : regime === "regular"
      ? "All issued bills have GST tax rates set and none are cancelled."
      : "All bills are active with none cancelled.";
  const who = latestCustomer ?? "Cash";
  const cancelNote = latest.status === "cancelled" ? ", cancelled" : "";
  const s3 = `The latest bill is ${latest.number} for ${who} (${formatINR(latest.totalPaise)}${cancelNote}).`;
  return `${s1} ${s2} ${s3}`;
}

function summarizeBill(session: Session, profile: Profile | null, billId: string): string {
  const lang = session.lang;
  const bill: Bill | undefined = session.ledger.bills.find((b) => b.id === billId);
  if (!bill) {
    if (lang === "hi") return "यह बिल नहीं मिला। बिल सूची से कोई बिल चुनें।";
    if (lang === "hinglish") return "Ye bill nahi mila. Bills screen par jaakar koi bill chunein.";
    return "This bill was not found. Open Bills to select a bill.";
  }

  const names = customerNameMap(session);
  const custName = bill.customerId ? (names.get(bill.customerId) ?? "Customer") : null;
  const regime = regimeOf(session.shop.taxStatus);
  const taxMissing = hasTaxNotSet(bill, regime);
  const upiId = profile?.upiId?.trim() || null;

  if (lang === "hi") {
    const s1 = `बिल ${bill.number} ${custName ?? "नकद (Cash)"} के लिए है, कुल राशि ${formatINR(bill.totalPaise)}।`;
    if (bill.status === "cancelled") {
      const reason = bill.cancelReason ? ` (${bill.cancelReason})` : "";
      return `${s1} यह बिल रद्द हो चुका है${reason}; इसकी लेजर एंट्री उलट दी गई है और बिल नंबर सुरक्षित है।`;
    }
    const s2 = regime === "regular"
      ? (taxMissing
        ? "इसमें कम से कम एक आइटम पर टैक्स दर सेट नहीं है, इसलिए यह बिल अभी GST-तैयार नहीं है।"
        : "इस रेगुलर GST बिल के सभी आइटम पर टैक्स दर सेट है।")
      : regime === "composition"
        ? "यह बिल कंपोज़िशन स्कीम के तहत बना है (अलग से GST नहीं जोड़ा गया)।"
        : "यह एक नॉन-GST बिल है (अनपंजीकृत दुकान प्रोफ़ाइल)।";
    const s3 = upiId
      ? `भुगतान लेने के लिए UPI QR (${upiId}) तैयार है।`
      : "बिल पर पेमेंट QR दिखाने के लिए सेटअप में अपना UPI ID जोड़ें।";
    return `${s1} ${s2} ${s3}`;
  }

  if (lang === "hinglish") {
    const s1 = `Bill ${bill.number} ${custName ?? "Cash"} ke liye hai, kul rakam ${formatINR(bill.totalPaise)}.`;
    if (bill.status === "cancelled") {
      const reason = bill.cancelReason ? ` (${bill.cancelReason})` : "";
      return `${s1} Ye bill cancel ho chuka hai${reason}; iski ledger entry reverse kar di gayi hai aur bill number surakshit hai.`;
    }
    const s2 = regime === "regular"
      ? (taxMissing
        ? "Ismein kam se kam ek item par tax rate set nahi hai, isliye ye bill abhi GST-ready nahi hai."
        : "Is regular GST bill ke sabhi items par tax rate set hai.")
      : regime === "composition"
        ? "Ye bill Composition scheme ke tahat bana hai (alag GST nahi laga)."
        : "Ye ek non-GST bill hai (unregistered shop profile).";
    const s3 = upiId
      ? `Payment lene ke liye UPI QR (${upiId}) taiyaar hai.`
      : "Bill par payment QR dikhane ke liye Setup mein apna UPI ID jodein.";
    return `${s1} ${s2} ${s3}`;
  }

  const s1 = `Bill ${bill.number} is for ${custName ?? "Cash"} totaling ${formatINR(bill.totalPaise)}.`;
  if (bill.status === "cancelled") {
    const reason = bill.cancelReason ? ` (${bill.cancelReason})` : "";
    return `${s1} This bill is cancelled${reason}, and its ledger entry has been reversed while keeping the bill number.`;
  }
  const s2 = regime === "regular"
    ? (taxMissing
      ? "Tax rate is not set on at least one item, so this bill is not GST-ready yet."
      : "GST tax rates are set on all items for this regular GST bill.")
    : regime === "composition"
      ? "Issued under the Composition scheme (no separate GST charged)."
      : "Issued as a non-GST bill under an unregistered shop profile.";
  const s3 = upiId
    ? `UPI QR collection is ready via ${upiId}.`
    : "Add your UPI ID in Setup if you want a payment QR code on this bill.";
  return `${s1} ${s2} ${s3}`;
}

function summarizeToday(session: Session, nowIso: string, dayKey: string): string {
  const lang = session.lang;
  const today = daySummary(session.ledger, dayKey);
  const splitTotal = today.cashSalesPaise + today.creditSalesPaise;
  const cashPct = splitTotal > 0 ? pct(today.cashSalesPaise, splitTotal) : 0;
  const creditPct = splitTotal > 0 ? 100 - cashPct : 0;
  const cashInflow = today.cashSalesPaise + today.paymentsPaise;

  const briefing = buildBriefing(session.ledger, session.customers, session.items, nowIso, "Asia/Kolkata");
  const briefingLines = renderBriefing(briefing, session.customers, lang);
  const yesterdayHighlight = briefingLines[0] ?? "";

  if (lang === "hi") {
    const s1 = splitTotal > 0
      ? `आज की कुल शुद्ध बिक्री ${formatINR(today.net)} है (${today.billCount} बिल) — इसमें ${cashPct}% नकद (${formatINR(today.cashSalesPaise)}) और ${creditPct}% उधार (${formatINR(today.creditSalesPaise)}) है।`
      : `आज की शुद्ध बिक्री ${formatINR(today.net)} है; अभी तक कोई नकद या उधार बिक्री दर्ज नहीं हुई है।`;
    const s2 = today.paymentsPaise === 0 && today.creditSalesPaise === 0
      ? `आज न कोई उधार भुगतान आया है और न नया उधार दिया गया (कुल नकद आवक ${formatINR(cashInflow)})।`
      : today.paymentsPaise >= today.creditSalesPaise
        ? `आज आया भुगतान (${formatINR(today.paymentsPaise)}) नए उधार (${formatINR(today.creditSalesPaise)}) से${today.paymentsPaise > today.creditSalesPaise ? ` ${formatINR(today.paymentsPaise - today.creditSalesPaise)} अधिक` : " बराबर"} है, जिससे कुल नकद आवक ${formatINR(cashInflow)} मज़बूत है।`
        : `आज दिया गया नया उधार (${formatINR(today.creditSalesPaise)}) आए भुगतान (${formatINR(today.paymentsPaise)}) से ${formatINR(today.creditSalesPaise - today.paymentsPaise)} अधिक है, और कुल नकद आवक ${formatINR(cashInflow)} रही।`;
    return yesterdayHighlight ? `${s1} ${s2} ${yesterdayHighlight}` : `${s1} ${s2}`;
  }

  if (lang === "hinglish") {
    const billWord = today.billCount === 1 ? "bill" : "bills";
    const s1 = splitTotal > 0
      ? `Aaj ki kul net bikri ${formatINR(today.net)} hai (${today.billCount} ${billWord}) — ismein ${cashPct}% cash (${formatINR(today.cashSalesPaise)}) aur ${creditPct}% udhaar (${formatINR(today.creditSalesPaise)}) hai.`
      : `Aaj ki net bikri ${formatINR(today.net)} hai; abhi tak koi cash ya udhaar bikri darj nahi hui.`;
    const s2 = today.paymentsPaise === 0 && today.creditSalesPaise === 0
      ? `Aaj na koi udhaar payment aaya hai na naya udhaar diya gaya (kul cash aavak ${formatINR(cashInflow)}).`
      : today.paymentsPaise >= today.creditSalesPaise
        ? `Aaj aaya hua payment (${formatINR(today.paymentsPaise)}) naye udhaar (${formatINR(today.creditSalesPaise)}) se${today.paymentsPaise > today.creditSalesPaise ? ` ${formatINR(today.paymentsPaise - today.creditSalesPaise)} zyada` : " barabar"} hai, jisse kul cash aavak ${formatINR(cashInflow)} mazboot hai.`
        : `Aaj diya gaya naya udhaar (${formatINR(today.creditSalesPaise)}) aaye hue payment (${formatINR(today.paymentsPaise)}) se ${formatINR(today.creditSalesPaise - today.paymentsPaise)} zyada hai, aur kul cash aavak ${formatINR(cashInflow)} raha.`;
    return yesterdayHighlight ? `${s1} ${s2} ${yesterdayHighlight}` : `${s1} ${s2}`;
  }

  const billWord = today.billCount === 1 ? "bill" : "bills";
  const s1 = splitTotal > 0
    ? `Today's net sales are ${formatINR(today.net)} across ${today.billCount} ${billWord} — ${cashPct}% cash (${formatINR(today.cashSalesPaise)}) and ${creditPct}% udhaar (${formatINR(today.creditSalesPaise)}).`
    : `Today's net sales are ${formatINR(today.net)} with no cash or udhaar sales recorded yet.`;
  const s2 = today.paymentsPaise === 0 && today.creditSalesPaise === 0
    ? `No udhaar payments were collected or new credit given today (net cash inflow ${formatINR(cashInflow)}).`
    : today.paymentsPaise >= today.creditSalesPaise
      ? `Payments collected today (${formatINR(today.paymentsPaise)}) cover new credit given (${formatINR(today.creditSalesPaise)})${today.paymentsPaise > today.creditSalesPaise ? ` by ${formatINR(today.paymentsPaise - today.creditSalesPaise)}` : ""}, keeping your net cash inflow healthy at ${formatINR(cashInflow)}.`
      : `New credit given today (${formatINR(today.creditSalesPaise)}) exceeds payments collected (${formatINR(today.paymentsPaise)}) by ${formatINR(today.creditSalesPaise - today.paymentsPaise)}, leaving net cash inflow at ${formatINR(cashInflow)}.`;
  return yesterdayHighlight ? `${s1} ${s2} ${yesterdayHighlight}` : `${s1} ${s2}`;
}

function regimeDisplay(regime: ReturnType<typeof regimeOf>, lang: Lang): string {
  if (lang === "hi") {
    if (regime === "regular") return "रेगुलर GST";
    if (regime === "composition") return "कंपोज़िशन GST";
    return "अनपंजीकृत (नॉन-GST)";
  }
  if (regime === "regular") return "Regular GST";
  if (regime === "composition") return "Composition GST";
  return "Unregistered (non-GST)";
}

function summarizeSetup(session: Session, profile: Profile | null): string {
  const lang = session.lang;
  const regime = regimeOf(session.shop.taxStatus);
  const regimeLabel = regimeDisplay(regime, lang);
  const shopName = profile?.name?.trim() || (lang === "hi" ? "आपकी दुकान" : lang === "hinglish" ? "Aapki dukaan" : "Your shop");
  const itemCount = session.items.length;
  const missingMrp = session.items.filter((i) => i.defaultPaise === null || i.defaultPaise === undefined).length;
  const missingTax = regime === "regular"
    ? session.items.filter((i) => i.taxRatePercent === null || i.taxRatePercent === undefined).length
    : 0;
  const missingHsn = regime === "regular"
    ? session.items.filter((i) => !i.hsn || i.hsn.trim() === "").length
    : 0;
  const upiId = profile?.upiId?.trim() || null;

  if (lang === "hi") {
    const s1 = `${shopName} अभी ${regimeLabel} श्रेणी में सेट है और सूची में ${itemCount} आइटम हैं।`;
    let s2: string;
    if (itemCount === 0) {
      s2 = "अभी कोई आइटम सेट नहीं है — वॉइस बिलिंग के लिए आइटम जोड़ें या स्टार्टर आइटम लोड करें।";
    } else if (regime === "regular") {
      const gaps: string[] = [];
      if (missingMrp > 0) gaps.push(`${missingMrp} में MRP नहीं है`);
      if (missingTax > 0) gaps.push(`${missingTax} में GST दर नहीं है`);
      if (missingHsn > 0) gaps.push(`${missingHsn} में HSN कोड नहीं है`);
      s2 = gaps.length > 0
        ? `आइटम जांच: ${gaps.join(", ")} — GST-तैयार बिल के लिए इन्हें पूरा करें।`
        : "सभी आइटम पर MRP, GST दर और HSN कोड सेट हैं।";
    } else {
      s2 = missingMrp > 0
        ? `${missingMrp} आइटम पर डिफ़ॉल्ट MRP मूल्य सेट नहीं है।`
        : "सभी आइटम पर डिफ़ॉल्ट MRP मूल्य सेट है।";
    }
    const s3 = upiId
      ? `QR पेमेंट लेने के लिए UPI ID (${upiId}) सेट है।`
      : "UPI ID अभी सेट नहीं है — बिलों पर QR पेमेंट लेने के लिए इसे यहाँ जोड़ें।";
    return `${s1} ${s2} ${s3}`;
  }

  if (lang === "hinglish") {
    const itemWord = itemCount === 1 ? "item" : "items";
    const s1 = `${shopName} abhi ${regimeLabel} regime par set hai aur item list mein ${itemCount} ${itemWord} hain.`;
    let s2: string;
    if (itemCount === 0) {
      s2 = "Abhi koi item set nahi hai — voice billing ke liye items jodein ya starter items load karein.";
    } else if (regime === "regular") {
      const gaps: string[] = [];
      if (missingMrp > 0) gaps.push(`${missingMrp} mein MRP missing hai`);
      if (missingTax > 0) gaps.push(`${missingTax} mein GST rate missing hai`);
      if (missingHsn > 0) gaps.push(`${missingHsn} mein HSN code missing hai`);
      s2 = gaps.length > 0
        ? `Item check: ${gaps.join(", ")} — GST-ready bills ke liye inhein yahan update karein.`
        : "Sabhi items par MRP, GST rate aur HSN code set hain.";
    } else {
      s2 = missingMrp > 0
        ? `${missingMrp} ${missingMrp === 1 ? "item mein" : "items mein"} default MRP set nahi hai.`
        : "Sabhi items par default MRP price set hai.";
    }
    const s3 = upiId
      ? `QR payment collection ke liye UPI ID (${upiId}) set hai.`
      : "UPI ID abhi set nahi hai — bills par QR payment lene ke liye ise yahan jodein.";
    return `${s1} ${s2} ${s3}`;
  }

  const itemWord = itemCount === 1 ? "item" : "items";
  const s1 = `${shopName} is configured under the ${regimeLabel} regime with ${itemCount} ${itemWord} in your price list.`;
  let s2: string;
  if (itemCount === 0) {
    s2 = "No items are configured yet — add items or load starter items for quick voice billing.";
  } else if (regime === "regular") {
    const gaps: string[] = [];
    if (missingMrp > 0) gaps.push(`${missingMrp} missing MRP`);
    if (missingTax > 0) gaps.push(`${missingTax} missing GST rate`);
    if (missingHsn > 0) gaps.push(`${missingHsn} missing HSN code`);
    s2 = gaps.length > 0
      ? `Item check: ${gaps.join(", ")} — update these for GST-ready bills.`
      : "All items have MRP, GST rates, and HSN codes configured.";
  } else {
    s2 = missingMrp > 0
      ? `${missingMrp} ${missingMrp === 1 ? "item is" : "items are"} missing a default MRP price.`
      : "All items have default MRP prices configured.";
  }
  const s3 = upiId
    ? `UPI ID (${upiId}) is set for QR payment collection.`
    : "UPI ID is not set yet — add it here to enable QR payment collection on bills.";
  return `${s1} ${s2} ${s3}`;
}

function summarizePulse(session: Session, dayKey: string): string {
  const lang = session.lang;
  const today = daySummary(session.ledger, dayKey);
  const rows = owedRows(session, null);
  const totalDue = rows.reduce((sum, r) => sum + r.balance, 0);
  const top = rows[0] ?? null;

  if (lang === "hi") {
    const s1 = `आज की शुद्ध बिक्री ${formatINR(today.net)} है (${today.billCount} बिल)।`;
    if (!top) {
      return `${s1} कुल उधार ₹0 बाकी है — सभी ग्राहकों का खाता साफ़ है और कोई वसूली लंबित नहीं है।`;
    }
    return `${s1} कुल उधार ${rows.length} ग्राहकों पर ${formatINR(totalDue)} बाकी है। वसूली में पहली प्राथमिकता ${top.customer.name} (${formatINR(top.balance)}) हैं।`;
  }

  if (lang === "hinglish") {
    const billWord = today.billCount === 1 ? "bill" : "bills";
    const s1 = `Aaj ki net bikri ${formatINR(today.net)} hai (${today.billCount} ${billWord}).`;
    if (!top) {
      return `${s1} Kul udhaar ₹0 baaki hai — sabhi grahakon ka khata saaf hai aur koi vasooli baaki nahi.`;
    }
    const grahak = rows.length === 1 ? "grahak" : "grahakon";
    return `${s1} Kul udhaar ${rows.length} ${grahak} par ${formatINR(totalDue)} baaki hai. Vasooli mein top priority ${top.customer.name} (${formatINR(top.balance)}) hain.`;
  }

  const billWord = today.billCount === 1 ? "bill" : "bills";
  const s1 = `Today's net sales stand at ${formatINR(today.net)} (${today.billCount} ${billWord}).`;
  if (!top) {
    return `${s1} Total udhaar due is ₹0 — all customer accounts are settled with no pending collections.`;
  }
  const custWord = rows.length === 1 ? "customer" : "customers";
  return `${s1} Total udhaar due is ${formatINR(totalDue)} across ${rows.length} ${custWord}. Top collection priority is ${top.customer.name} at ${formatINR(top.balance)}.`;
}

/**
 * Thoughtful, munim/accountant-style spoken summary (2-4 concise sentences, in `session.lang`)
 * interpreting what is currently on screen. Pure: no DOM, no clock, no network.
 */
export function accountantSummaryForScreen(input: AccountantSummaryInput): string {
  const { session, profile, view, nowIso, dayKey, lastReply } = input;
  switch (view.name) {
    case "khata":
      return summarizeKhata(session, nowIso);
    case "customer":
      return summarizeCustomer(session, view.id, nowIso);
    case "bills":
      return summarizeBills(session);
    case "bill":
      return summarizeBill(session, profile, view.id);
    case "today":
      return summarizeToday(session, nowIso, dayKey);
    case "setup":
      return summarizeSetup(session, profile);
    case "home":
    case "talk":
      if (lastReply && lastReply.trim() !== "") return lastReply;
      return summarizePulse(session, dayKey);
  }
}

const TX_OR_MONEY_GUARD =
  /[0-9०-९]|\b(rupaye|rupees?|rs|paise|paisa|kg|kilo|gram|grams|litre|liter|ml|packet|dozen|quintal|paid|payment|bhugtan|diye|diya|mile|mila|likh|likho|likhein|banao|banani|banaye|make|create|add|undo|cancel|radd|reverse|hata|hatao|delete)\b|(रुपये|रुपए|पैसे|किलो|लीटर|पैकेट|दिए|दिया|मिले|मिला|पेमेंट|भुगतान|लिखो|लिख|बनाओ|रद्द|कैंसल|हटाओ)/i;

const QUESTION_CUES = new Set([
  "kya", "kaisa", "kaisi", "kaise", "haal", "chal", "raha", "rahi", "rahe",
  "batao", "bata", "bataiye", "bataye", "samjhao", "samjha", "samjhaiye",
  "check", "status", "summary", "summarize", "overview", "report", "pulse", "review", "audit", "update", "health", "condition",
  "how", "what", "tell", "explain", "describe", "doing", "going", "looking", "ready", "complete",
  "क्या", "कैसा", "कैसी", "कैसे", "हाल", "चल", "रहा", "रही", "बताओ", "बताइए", "बताएं", "बता",
  "समझाओ", "समझाइए", "जांच", "जांचो", "सारांश", "रिपोर्ट", "स्थिति",
]);

const KHATA_TARGETS = new Set([
  "khata", "khate", "khaata", "khaate", "ledger", "receivables", "udhaari", "udhari",
  "खाता", "खाते", "लेजर", "उधारी",
]);

const BILLS_TARGETS = new Set([
  "bill", "bills", "invoice", "invoices", "parchi", "billing",
  "बिल", "बिल्स", "पर्ची", "इनवॉइस",
]);

const TODAY_STRONG_TARGETS = new Set([
  "aaj", "today", "todays", "daily", "आज",
]);

const HISAAB_TARGETS = new Set([
  "hisaab", "hisab", "हिसाब",
]);

const SETUP_STRICT_TARGETS = new Set([
  "setup", "setting", "settings", "profile", "config",
  "सेटअप", "सेटिंग", "सेटिंग्स", "प्रोफाइल",
]);

const SETUP_SOFT_TARGETS = new Set([
  "gst", "upi", "inventory", "items", "यूपीआई",
]);

function normalizeWords(text: string): string[] {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Detects open-ended questions asking about khata, bills/bill, aaj ka hisaab/today, or setup/settings
 * (e.g. "khata kaisa chal raha hai", "aaj ka hisaab batao", "bills ka kya haal hai", "setup check karo").
 * Returns null for money/transaction commands, pure navigation commands, or ambiguous multi-target queries.
 */
export function detectScreenQuestionTarget(text: string): ScreenQuestionTarget | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (TX_OR_MONEY_GUARD.test(trimmed)) return null;

  const toks = normalizeWords(trimmed);
  if (toks.length === 0 || toks.length > 12) return null;

  const hasCue = toks.some((w) => QUESTION_CUES.has(w)) || trimmed.includes("?");
  if (!hasCue) return null;

  const hasKhata = toks.some((w) => KHATA_TARGETS.has(w));
  const hasBills = toks.some((w) => BILLS_TARGETS.has(w));
  const hasTodayStrong = toks.some((w) => TODAY_STRONG_TARGETS.has(w));
  const hasHisaab = toks.some((w) => HISAAB_TARGETS.has(w));
  const hasSetupStrict = toks.some((w) => SETUP_STRICT_TARGETS.has(w));
  const hasSetupSoft = toks.some((w) => SETUP_SOFT_TARGETS.has(w));

  const hits = new Set<ScreenQuestionTarget>();
  if (hasKhata) hits.add("khata");
  if (hasBills) hits.add("bills");
  if (hasSetupStrict) hits.add("setup");
  if (hasTodayStrong || (hasHisaab && !hasKhata && !hasBills && !hasSetupStrict)) hits.add("today");
  if (hits.size === 0 && hasSetupSoft) hits.add("setup");

  return hits.size === 1 ? [...hits][0] : null;
}
