// K25 §5: the command registry is complete, pure, and covers every data-act in the UI.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { matchVoiceCommand, NON_VOICE_ACTIONS, pickPosition, VOICE_COMMANDS } from "./commands";

const CUSTOMERS = [
  { id: "c1", name: "Sharma ji" },
  { id: "c2", name: "Ram Kumar" },
  { id: "c3", name: "Ram Lal" },
];

describe("command registry (K25 §1)", () => {
  it("every command has non-empty hi, hinglish and en phrases", () => {
    for (const cmd of VOICE_COMMANDS) {
      for (const lang of ["hi", "hinglish", "en"] as const) {
        expect(cmd.phrases[lang].length, `${cmd.id} ${lang}`).toBeGreaterThan(0);
      }
    }
  });

  it("command ids are unique", () => {
    const ids = VOICE_COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("money, confirmation and question utterances return null", () => {
    for (const text of ["khata mein 200 likho", "ek kilo atta", "aaj ka total", "kiska baaki hai", "haan", "ji", "namaste", "kya kal ka bill kholo", "cancel bill entry"]) {
      expect(matchVoiceCommand(text, CUSTOMERS), text).toBeNull();
    }
  });

  it("list position picking returns a 0-based index", () => {
    expect(pickPosition("pehla")).toBe(0);
    expect(pickPosition("doosra")).toBe(1);
    expect(pickPosition("first")).toBe(0);
    expect(pickPosition("fifth")).toBe(4);
    expect(pickPosition("3")).toBe(2);
    expect(pickPosition("pehla wala")).toBeNull();
  });

  it("a confirm-risk command is reported with its risk and is not an app action", () => {
    const m = matchVoiceCommand("last bill share karo", CUSTOMERS);
    expect(m?.id).toBe("bill.share");
    expect(m?.risk).toBe("confirm");
    expect(m?.action).toEqual({ type: "share_last_bill" });
  });

  it("an ambiguous customer name never opens a customer", () => {
    expect(matchVoiceCommand("Ram kholo", CUSTOMERS)).toBeNull();
  });

  it("audio-first screen read, filter, pick, stop, continuous and talk actions match cleanly", () => {
    expect(matchVoiceCommand("sunao", CUSTOMERS)?.action).toEqual({ type: "read_screen" });
    expect(matchVoiceCommand("bill sunao", CUSTOMERS)?.action).toEqual({ type: "read_screen" });
    expect(matchVoiceCommand("baaki", CUSTOMERS)?.action).toEqual({ type: "filter_khata", filter: "baaki" });
    expect(matchVoiceCommand("pehla", CUSTOMERS)?.action).toEqual({ type: "pick_item", position: 0 });
    expect(matchVoiceCommand("bas", CUSTOMERS)?.action).toEqual({ type: "stop_speaking" });
    expect(matchVoiceCommand("lagatar suno", CUSTOMERS)?.action).toEqual({ type: "set_continuous", enabled: true });
    expect(matchVoiceCommand("talk kholo", CUSTOMERS)?.action).toEqual({ type: "navigate", view: "talk" });
  });

  it("customer, bill, and setup exact commands match expected actions, ids, and risk", () => {
    const cases: Array<{ phrases: string[]; id: string; risk: "safe" | "confirm"; type: string }> = [
      { phrases: ["bill banao", "make bill", "invoice banao", "बिल बनाओ"], id: "customer.bill", risk: "safe", type: "customer_bill" },
      { phrases: ["payment lo", "jama karo", "take payment", "पेमेंट लो", "जमा करो"], id: "customer.payment", risk: "safe", type: "customer_payment" },
      { phrases: ["hisab bhejo", "statement bhejo", "send statement", "हिसाब भेजो"], id: "customer.statement", risk: "confirm", type: "customer_statement" },
      { phrases: ["pdf download karo", "download pdf", "पीडीएफ डाउनलोड करो"], id: "bill.pdf", risk: "safe", type: "bill_pdf" },
      { phrases: ["bill copy karo", "copy bill", "बिल कॉपी करो"], id: "bill.copy", risk: "safe", type: "bill_copy" },
      { phrases: ["upi dikhao", "show upi", "qr dikhao", "यूपीआई दिखाओ"], id: "bill.upi", risk: "safe", type: "bill_upi" },
      { phrases: ["nayi dukaan", "reset shop", "new shop", "नई दुकान"], id: "setup.reset", risk: "confirm", type: "setup_reset" },
    ];
    for (const c of cases) {
      for (const phrase of c.phrases) {
        const m = matchVoiceCommand(phrase, CUSTOMERS);
        expect(m, phrase).toEqual({ id: c.id, risk: c.risk, action: { type: c.type } });
      }
    }
    for (const moneyOrNamed of ["Sharma ji ka bill banao", "500 jama karo", "Sharma ji se payment lo", "Sharma ji ka hisab bhejo"]) {
      expect(matchVoiceCommand(moneyOrNamed, CUSTOMERS), moneyOrNamed).toBeNull();
    }
  });
});

describe("data-act coverage guard (K25 §2)", () => {
  const appSource = fs.readFileSync(path.join(__dirname, "../ui/app.ts"), "utf8");
  const dataActs = [...new Set([...appSource.matchAll(/data-act="([^"]+)"/g)].map((m) => m[1]))];
  const covered = new Set(VOICE_COMMANDS.flatMap((c) => c.uiActions));

  it("finds the data-act attributes in the UI", () => {
    expect(dataActs.length).toBeGreaterThan(0);
  });

  it("every data-act is in a command's uiActions or NON_VOICE_ACTIONS", () => {
    const missing = dataActs.filter((a) => !covered.has(a) && !(a in NON_VOICE_ACTIONS));
    expect(missing).toEqual([]);
  });

  it("every NON_VOICE_ACTIONS entry has a reason", () => {
    for (const [act, reason] of Object.entries(NON_VOICE_ACTIONS)) {
      expect(reason.trim().length, act).toBeGreaterThan(0);
    }
  });
});

describe("registry purity (K25 §1)", () => {
  it("the registry source has no clock, network or DOM", () => {
    const src = fs.readFileSync(path.join(__dirname, "commands.ts"), "utf8");
    for (const banned of ["Date.now", "fetch(", "document.", "window."]) {
      expect(src.includes(banned), banned).toBe(false);
    }
  });
});
