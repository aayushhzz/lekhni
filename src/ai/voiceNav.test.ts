// Unit tests for deterministic voice-only app navigation & controls (Hindi, Hinglish, English).
// Verifies every navigation/control intent AND verifies sales, payments, balance queries, and confirmations return null.
import { describe, expect, it } from "vitest";
import { parse } from "../parser/parse";
import { parseVoiceControl, type VoiceCustomerRef } from "./voiceNav";

const CUSTOMERS: VoiceCustomerRef[] = [
  { id: "c1", name: "Sharma ji" },
  { id: "c2", name: "Verma ji" },
  { id: "c3", name: "Priya" },
  { id: "c4", name: "Ramesh Yadav" },
];

describe("parseVoiceControl — navigation", () => {
  it("recognizes home navigation in English, Hinglish, and Hindi", () => {
    for (const phrase of ["home", "home jao", "ghar", "ghar jao", "go to home", "मुख्य पेज", "होम", "होम जाओ"]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "navigate", view: "home" });
    }
  });

  it("recognizes khata navigation in English, Hinglish, and Hindi", () => {
    for (const phrase of [
      "khata kholo",
      "show khata",
      "open khata",
      "customer list",
      "grahak list",
      "खाता खोलो",
      "ग्राहक लिस्ट",
    ]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "navigate", view: "khata" });
    }
  });

  it("recognizes bills navigation in English, Hinglish, and Hindi", () => {
    for (const phrase of ["bills dikhao", "show bills", "open bills", "bill list", "बिल दिखाओ", "बिल्स खोलो"]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "navigate", view: "bills" });
    }
  });

  it("recognizes today summary screen navigation in English, Hinglish, and Hindi", () => {
    for (const phrase of [
      "aaj ka hisaab kholo",
      "aaj ka hisaab dikhao",
      "daily summary screen",
      "today's summary",
      "open today",
      "आज का हिसाब खोलो",
      "आज का हिसाब दिखाओ",
    ]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "navigate", view: "today" });
    }
  });

  it("recognizes setup navigation in English, Hinglish, and Hindi", () => {
    for (const phrase of [
      "setup kholo",
      "settings",
      "open setup",
      "open settings",
      "सेटिंग खोलो",
      "दुकान सेटअप",
    ]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "navigate", view: "setup" });
    }
  });

  it("opens specific customer khata across scripts while obeying C2/C3 disambiguation", () => {
    expect(parseVoiceControl("Sharma ji ka khata kholo", CUSTOMERS)).toEqual({
      type: "open_customer",
      customerId: "c1",
      customerName: "Sharma ji",
    });
    expect(parseVoiceControl("open Sharma", CUSTOMERS)).toEqual({
      type: "open_customer",
      customerId: "c1",
      customerName: "Sharma ji",
    });
    expect(parseVoiceControl("शर्मा जी का खाता खोलो", CUSTOMERS)).toEqual({
      type: "open_customer",
      customerId: "c1",
      customerName: "Sharma ji",
    });
    expect(parseVoiceControl("वर्मा जी का खाता खोलो", CUSTOMERS)).toEqual({
      type: "open_customer",
      customerId: "c2",
      customerName: "Verma ji",
    });
    expect(parseVoiceControl("Ramesh Yadav ka khata dikhao", CUSTOMERS)).toEqual({
      type: "open_customer",
      customerId: "c4",
      customerName: "Ramesh Yadav",
    });
    expect(parseVoiceControl("रमेश यादव का खाता खोलो", CUSTOMERS)).toEqual({
      type: "open_customer",
      customerId: "c4",
      customerName: "Ramesh Yadav",
    });
    expect(parseVoiceControl("show Priya's khata", CUSTOMERS)).toEqual({
      type: "open_customer",
      customerId: "c3",
      customerName: "Priya",
    });

    // Exact match wins over partial match (C2/C3)
    const withExact: VoiceCustomerRef[] = [
      { id: "x1", name: "Sharma" },
      { id: "x2", name: "Ramesh Sharma" },
    ];
    expect(parseVoiceControl("open Sharma", withExact)).toEqual({
      type: "open_customer",
      customerId: "x1",
      customerName: "Sharma",
    });

    // Ambiguous partial match returns null (never guesses between two customers)
    const ambiguous: VoiceCustomerRef[] = [
      { id: "y1", name: "Ramesh Sharma" },
      { id: "y2", name: "Suresh Sharma" },
    ];
    expect(parseVoiceControl("Sharma ji ka khata kholo", ambiguous)).toBeNull();

    // Unknown customer returns null (does NOT misroute to generic khata screen)
    expect(parseVoiceControl("Unknown Person ka khata kholo", CUSTOMERS)).toBeNull();
  });
});

describe("parseVoiceControl — app & voice controls", () => {
  it("switches language between hi, hinglish, and en", () => {
    for (const phrase of ["hindi mein bolo", "switch to hindi", "हिंदी में बोलो"]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "set_lang", lang: "hi" });
    }
    for (const phrase of ["english mein bolo", "switch to english", "अंग्रेज़ी में बोलो"]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "set_lang", lang: "en" });
    }
    for (const phrase of ["hinglish mein bolo", "switch to hinglish", "हिंग्लिश में बोलो"]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "set_lang", lang: "hinglish" });
    }
  });

  it("controls voice output (mute / unmute)", () => {
    for (const phrase of ["awaaz band karo", "mute", "chup raho", "आवाज़ बंद करो", "आवाज़ बंद कर दो"]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "set_voice", enabled: false });
    }
    for (const phrase of ["awaaz chalu karo", "unmute", "आवाज़ चालू करो", "voice on"]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "set_voice", enabled: true });
    }
  });

  it("toggles dark and light theme", () => {
    for (const phrase of ["dark mode", "डार्क मोड", "light mode off"]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "set_theme", theme: "dark" });
    }
    for (const phrase of ["light mode", "लाइट मोड", "dark mode band karo"]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "set_theme", theme: "light" });
    }
  });

  it("recognizes demo loading, bill sharing, and go back", () => {
    for (const phrase of ["demo kholo", "load demo", "डेमो चलाओ", "sample shop"]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "load_demo" });
    }
    for (const phrase of ["last bill share karo", "bill bhejo", "share bill", "आखिरी बिल भेजो"]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "share_last_bill" });
    }
    for (const phrase of ["wapas jao", "go back", "piche jao", "वापस जाओ"]) {
      expect(parseVoiceControl(phrase, CUSTOMERS), phrase).toEqual({ type: "go_back" });
    }
  });
});

describe("parseVoiceControl — never hijacks ledger commands or queries", () => {
  it("returns null for sales, payments, balance queries, confirmations, undo, greetings, and questions", () => {
    const k04AndAssistantUtterances = [
      // Balance & total queries (must stay in K04 / Assistant!)
      "Sharma ji ka balance batao",
      "Sharma ji ka kitna baaki hai",
      "शर्मा जी का कितना बाकी है?",
      "aaj ka total kitna hua",
      "aaj ka hisaab",
      "आज का कुल हिसाब बताओ",
      "kiska kitna baaki hai",
      "मेरा सबसे ज़्यादा बाकी किस पर है?",
      "Who owes me the most?",
      // Sales & payments
      "Sharma ji ko 2 kilo atta, 120 rupaye, udhaar",
      "Ramesh ne 500 rupaye diye",
      "रमेश ने ५०० रुपये दिए",
      "2 kg atta ghar bhejo",
      "500 wapas diye",
      "Ramesh Yadav ka bill banao",
      "bill cancel karo",
      // Confirmations, denials, undo, greetings, bare customer answer
      "haan",
      "nahi",
      "हाँ",
      "नहीं",
      "ji",
      "ok",
      "undo",
      "pichli entry hatao",
      "cancel",
      "namaste",
      "hello",
      "Sharma ji",
      // Open-ended assistant questions mentioning control words
      "What is the GST rate?",
      "dark mode kya hota hai?",
      "bills kaise dekhte hain?",
      "English mein bill kaise bhejein?",
      "",
      "   ",
    ];

    for (const text of k04AndAssistantUtterances) {
      expect(parseVoiceControl(text, CUSTOMERS), text).toBeNull();
    }

    // Confirm K04 still owns balance, sale, payment, and daily total directly
    expect(parse("Sharma ji ka balance batao")).toMatchObject({ intent: "query_balance" });
    expect(parse("Ramesh ne 500 rupaye diye")).toMatchObject({ intent: "payment", amountPaise: 50000 });
    expect(parse("Sharma ji ko 2 kilo atta, 120 rupaye, udhaar")).toMatchObject({ intent: "sale", amountPaise: 12000 });
    expect(parse("aaj ka total kitna hua")).toMatchObject({ intent: "query_daily_total" });
  });
});
