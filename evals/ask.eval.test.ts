// `npm run eval` — K20 ask scenarios against a fixed ledger (src/ask/testkit.ts). Each scenario is one question.
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ask } from "../src/ask/ask";
import { fixtureInput } from "../src/ask/testkit";

interface AskScenario {
  id: string;
  utterance: string;
  expect: { kind: string; q?: string; valuePaise?: number; reason?: string };
}

const scenarios: AskScenario[] = JSON.parse(fs.readFileSync(path.join(__dirname, "scenarios/ask/ask.json"), "utf8"));
const results: { id: string; passed: boolean; failures: string[] }[] = [];

describe("ask evals", () => {
  for (const s of scenarios) {
    it(`${s.id}: "${s.utterance}"`, async () => {
      const r = await ask(s.utterance, fixtureInput());
      const failures: string[] = [];
      if (r.kind !== s.expect.kind) failures.push(`kind: want ${s.expect.kind}, got ${r.kind}`);
      if (r.kind === "answer") {
        if (s.expect.q !== undefined && r.answer.plan.q !== s.expect.q) failures.push(`q: want ${s.expect.q}, got ${r.answer.plan.q}`);
        if (s.expect.valuePaise !== undefined && r.answer.valuePaise !== s.expect.valuePaise) {
          failures.push(`valuePaise: want ${s.expect.valuePaise}, got ${r.answer.valuePaise}`);
        }
      }
      if (r.kind === "clarify" && s.expect.reason !== undefined && r.reason !== s.expect.reason) {
        failures.push(`reason: want ${s.expect.reason}, got ${r.reason}`);
      }
      results.push({ id: s.id, passed: failures.length === 0, failures });
      expect(failures, failures.join("\n")).toEqual([]);
    });
  }
});

afterAll(() => {
  const passed = results.filter((r) => r.passed).length;
  console.log(`\nEVAL ${passed}/${results.length} ask scenarios passed`);
});
