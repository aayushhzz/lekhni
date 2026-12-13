// `npm run eval` — K30 voice entry scenarios: a fixed clock and fixed customers, and the expected proposal, clarify or null (not an entry).
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { parseEntry, type EntryContext } from "../src/ui/voiceEntry";

interface Scenario { id: string; text: string; expect: unknown }

const ctx: EntryContext = {
  now: "2026-12-13T04:30:00.000Z", // 13 Dec 2026, 10:00 IST
  customers: [{ id: "c1", name: "Test Sharma ji" }, { id: "c2", name: "Test Ramesh" }],
};
const scenarios: Scenario[] = JSON.parse(fs.readFileSync(path.join(__dirname, "scenarios/cashentry/cashentry.json"), "utf8"));
const results: { id: string; passed: boolean }[] = [];

describe("cash entry evals", () => {
  for (const s of scenarios) {
    it(s.id, () => {
      const got = parseEntry(s.text, ctx);
      results.push({ id: s.id, passed: JSON.stringify(got) === JSON.stringify(s.expect) });
      expect(got).toEqual(s.expect);
    });
  }
});

afterAll(() => {
  const passed = results.filter((r) => r.passed).length;
  console.log(`EVAL ${passed}/${scenarios.length} cash entry scenarios passed (K30, no model, no network)`);
});
