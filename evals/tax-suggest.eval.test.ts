// `npm run eval` — tax-rate suggestions. A suggested CBIC rate must not be used until the owner confirms it.
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { resolveItemTax, suggestTaxRate } from "../src/tax/suggest";

interface Scenario {
  id: string;
  item: { name: string; hsn?: string | null };
  typedRate: number | null;
  typedHsn?: string | null;
  ownerConfirmed: boolean;
  expectRate: number | null;
  expectSource: "typed" | "confirmed-suggestion" | "not-set";
}

const scenarios: Scenario[] = [
  { id: "atta-unconfirmed", item: { name: "Atta", hsn: "1101" }, typedRate: null, ownerConfirmed: false, expectRate: null, expectSource: "not-set" },
  { id: "atta-confirmed", item: { name: "Atta", hsn: "1101" }, typedRate: null, ownerConfirmed: true, expectRate: 5, expectSource: "confirmed-suggestion" },
  { id: "tea-by-name-unconfirmed", item: { name: "Tea powder" }, typedRate: null, ownerConfirmed: false, expectRate: null, expectSource: "not-set" },
  { id: "tea-by-name-confirmed", item: { name: "Tea powder" }, typedRate: null, ownerConfirmed: true, expectRate: 5, expectSource: "confirmed-suggestion" },
  { id: "soap-confirmed-shows-5", item: { name: "Lux soap", hsn: "3401" }, typedRate: null, ownerConfirmed: true, expectRate: 5, expectSource: "confirmed-suggestion" },
  { id: "salt-no-snapshot-row", item: { name: "Salt", hsn: "2501" }, typedRate: null, ownerConfirmed: true, expectRate: null, expectSource: "not-set" },
  { id: "owner-typed-wins-over-suggestion", item: { name: "Atta", hsn: "1101" }, typedRate: 12, ownerConfirmed: false, expectRate: 12, expectSource: "typed" },
  { id: "owner-typed-wins-even-if-confirmed", item: { name: "Atta", hsn: "1101" }, typedRate: 12, ownerConfirmed: true, expectRate: 12, expectSource: "typed" },
];

const results: { id: string; passed: boolean }[] = [];

describe("tax suggestion evals", () => {
  for (const s of scenarios) {
    it(s.id, () => {
      const suggestion = suggestTaxRate(s.item);
      const r = resolveItemTax({ typedRate: s.typedRate, typedHsn: s.typedHsn ?? null, suggestion, ownerConfirmed: s.ownerConfirmed });
      results.push({ id: s.id, passed: r.taxRatePercent === s.expectRate && r.source === s.expectSource });
      expect(r.taxRatePercent).toBe(s.expectRate);
      expect(r.source).toBe(s.expectSource);
    });
  }
});

afterAll(() => {
  const passed = results.filter((r) => r.passed).length;
  fs.writeFileSync(path.join(__dirname, "tax-suggest-report.json"), JSON.stringify({ passed, total: results.length, results }, null, 2));
  console.log(`\nEVAL ${passed}/${results.length} tax suggestion scenarios passed`);
});
