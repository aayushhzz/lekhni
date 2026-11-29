// Proves the harness can fail. A green eval only means something if these pass (specs/K13 §8).
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  balanceOf,
  checkBill,
  checkBillNumbers,
  checkBills,
  checkLedger,
  checkSingleShop,
  type LedgerEntry,
} from "../src/ledger/invariants";
import { checkParse, EXPECT_KEYS, type ParseScenario } from "./expect";

const base: LedgerEntry = { id: "e1", customerId: "c1", kind: "credit_sale", amountPaise: 100, reversesEntryId: null, confirmedByUser: true };

describe("ledger checks catch broken ledgers", () => {
  it("a deliberately broken ledger fails the expected invariants", () => {
    const broken: LedgerEntry[] = [
      { ...base, id: "e1", amountPaise: 99.5 },                       // I2
      { ...base, id: "e2", kind: "reversal", amountPaise: 50, reversesEntryId: "e1" }, // I4 (must be -99.5 and is not)
      { ...base, id: "e3", confirmedByUser: false },                  // I6
    ];
    const out = checkLedger([], broken).join("\n");
    expect(out).toMatch(/I2/);
    expect(out).toMatch(/I4/);
    expect(out).toMatch(/I6/);
  });
  it("a removed entry fails I1", () => {
    expect(checkLedger([base], []).join()).toMatch(/I1/);
  });
  it("I3 derived balance detects drift from sum of entries", () => {
    const entries: LedgerEntry[] = [
      { ...base, id: "e1", amountPaise: 12000 },
      { ...base, id: "e2", kind: "payment", amountPaise: -5000 },
    ];
    expect(balanceOf(entries, "c1")).toBe(7000);
    expect(balanceOf(entries, "c1")).not.toBe(12000);
  });
  it("I5, I7, I8, I9 catch broken bills, sequences, bill state, and multi-shop ledgers", () => {
    expect(checkBill({ totalPaise: 100, lines: [{ taxablePaise: 50, taxPaise: 10, linePaise: 60 }] }).join()).toMatch(/I5/);
    expect(checkBillNumbers(["KB/2026-27/0001", "KB/2026-27/0003"]).join()).toMatch(/I7/);
    expect(checkBills([{ id: "b1", entryId: "e1", status: "cancelled" }], [base]).join()).toMatch(/I8/);
    expect(checkSingleShop(["s1", "s2"]).join()).toMatch(/I9/);
  });
});

describe("parse expectation checker", () => {
  it("passes a matching command and reports every mismatched key", () => {
    expect(checkParse({ intent: "yes" }, { intent: "yes" })).toEqual([]);
    const out = checkParse({ intent: "sale", amountPaise: 1, customer: "A" }, { intent: "no" });
    expect(out).toHaveLength(3);
  });
  it("compares items by name, qty and unit only", () => {
    const cmd = { intent: "sale" as const, customer: null, credit: null, amountPaise: null,
      items: [{ name: "atta", qty: 2, unit: "kg", qtyBase: 2000 }], confidence: "high" as const };
    expect(checkParse({ items: [{ name: "atta", qty: 2, unit: "kg" }] }, cmd)).toEqual([]);
  });
});

describe("parse scenario file is well-formed", () => {
  const all: ParseScenario[] = JSON.parse(fs.readFileSync(path.join(__dirname, "scenarios/parse/parse.json"), "utf8"));
  it("has enough scenarios and unique ids", () => {
    expect(all.length).toBeGreaterThanOrEqual(15);
    expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
  });
  it("uses only known expectation keys (typos cannot pass silently)", () => {
    for (const s of all) {
      for (const k of Object.keys(s.expect)) expect(EXPECT_KEYS, `${s.id}: ${k}`).toContain(k);
    }
  });
  it("money expectations are integer paise", () => {
    for (const s of all) {
      const a = s.expect.amountPaise;
      if (a !== undefined && a !== null) expect(Number.isInteger(a), s.id).toBe(true);
    }
  });
  it("the scenario folder is where the runner expects it", () => {
    expect(fs.existsSync(path.join(__dirname, "scenarios/parse"))).toBe(true);
  });
});

describe("conversation scenario file is well-formed (K13 §3)", () => {
  const CONV_EXPECT_KEYS = ["outcome", "reply", "readbackTotal", "entries", "bills", "pending", "balance"];
  const all = JSON.parse(
    fs.readFileSync(path.join(__dirname, "scenarios/conversation/conversation.json"), "utf8"),
  ) as { id: string; turns: { expect: Record<string, unknown> }[] }[];

  it("has unique scenario ids and uses only known expectation keys", () => {
    expect(all.length).toBeGreaterThanOrEqual(10);
    expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
    for (const sc of all) {
      for (const turn of sc.turns) {
        for (const k of Object.keys(turn.expect)) {
          expect(CONV_EXPECT_KEYS, `${sc.id}: ${k}`).toContain(k);
        }
      }
    }
  });
});
