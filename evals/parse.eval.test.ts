// `npm run eval` — runs every parse scenario against the real parser and writes evals/report.json.
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parse } from "../src/parser/parse";
import { checkParse, type ParseScenario } from "./expect";

const scenarios: ParseScenario[] = JSON.parse(
  fs.readFileSync(path.join(__dirname, "scenarios/parse/parse.json"), "utf8"),
);
const results: { id: string; passed: boolean; failures: string[] }[] = [];

describe("parse evals", () => {
  for (const s of scenarios) {
    it(`${s.id}: "${s.utterance}"`, () => {
      const failures = checkParse(s.expect, parse(s.utterance));
      results.push({ id: s.id, passed: failures.length === 0, failures });
      expect(failures, failures.join("\n")).toEqual([]);
    });
  }
});

afterAll(() => {
  const passed = results.filter((r) => r.passed).length;
  fs.writeFileSync(path.join(__dirname, "report.json"), JSON.stringify({ passed, total: results.length, results }, null, 2));
  console.log(`\nEVAL ${passed}/${results.length} parse scenarios passed`);
});
