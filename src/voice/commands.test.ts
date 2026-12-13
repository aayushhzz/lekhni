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
