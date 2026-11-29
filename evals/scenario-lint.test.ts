import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { lintScenarioFile, SCENARIO_SCHEMAS } from "./lint";
import { validateRecord } from "../scripts/pilot/lib.mjs";

const ROOT = path.join(__dirname, "scenarios");

function listFiles(dir: string, rel = ""): string[] {
  return fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? listFiles(dir, path.join(rel, d.name)) : [path.join(rel, d.name)],
  );
}

describe("scenario lint on every eval folder (K13 §3)", () => {
  const files = listFiles(ROOT).map((f) => f.split(path.sep).join("/"));

  it("every scenario file has a lint schema, and the real files pass", () => {
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const doc = JSON.parse(fs.readFileSync(path.join(ROOT, f), "utf8"));
      expect(lintScenarioFile(f, doc), f).toEqual([]);
    }
  });

  it("every schema points at a file that exists", () => {
    for (const f of Object.keys(SCENARIO_SCHEMAS)) expect(files, f).toContain(f);
  });

  it("a file with no schema fails", () => {
    expect(lintScenarioFile("parse/new.json", [])[0]).toMatch(/no lint schema/);
  });

  it("a typo in a parse expectation key fails", () => {
    const doc = [{ id: "x", utterance: "do kilo atta", expect: { amountPaiss: 100 } }];
    expect(lintScenarioFile("parse/parse.json", doc).join(" ")).toMatch(/unknown key "amountPaiss"/);
  });

  it("a typo in a parse scenario's own key fails", () => {
    const doc = [{ id: "x", utterence: "do kilo atta", expect: {} }];
    expect(lintScenarioFile("parse/parse.json", doc).join(" ")).toMatch(/unknown key "utterence"/);
  });

  it("a typo in a conversation expectation or balance key fails", () => {
    const outcome = [{ id: "c", turns: [{ at: "t", utterance: "u", expect: { outcom: "saved" } }] }];
    expect(lintScenarioFile("conversation/conversation.json", outcome).join(" ")).toMatch(/unknown key "outcom"/);
    const balance = [{ id: "c", turns: [{ at: "t", utterance: "u", expect: { balance: { custmer: "Sharma", paise: 1 } } }] }];
    expect(lintScenarioFile("conversation/conversation.json", balance).join(" ")).toMatch(/unknown key "custmer"/);
  });

  it("a typo in the shop fixture fails", () => {
    const doc = { shop: { id: "s", prefx: "LKH" }, customers: [], items: [] };
    expect(lintScenarioFile("conversation/shop.json", doc).join(" ")).toMatch(/unknown key "prefx"/);
  });
});

describe("pilot record lint (K12 §2 data rules)", () => {
  const base = { type: "support", at: "2026-12-10T10:00:00.000Z", shopCode: "S01", week: 1, area: "voice", question: "do kilo" };

  it("a valid record passes", () => {
    expect(validateRecord(base)).toEqual([]);
  });

  it("a typo in a pilot record key fails", () => {
    expect(validateRecord({ ...base, questoin: "do kilo" }).join(" ")).toMatch(/field "questoin" is not allowed/);
  });
});
