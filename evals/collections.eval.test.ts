// `npm run eval` — K21 collections scenarios: a fixed ledger and customer list, and the expected daily plan.
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { appendEntry, emptyLedger } from "../src/ledger/ledger";
import type { StoredEntry } from "../src/ledger/types";
import { planCollections } from "../src/collections/plan";

interface Scenario {
  id: string;
  now: string;
  customers: { id: string; name: string; phone: string | null; consent: boolean }[];
  entries: { customerId: string; kind: StoredEntry["kind"]; amountPaise: number; createdAt: string }[];
  expect: { queue: string[]; noPhone: string[]; more: number };
}

const scenarios: Scenario[] = JSON.parse(fs.readFileSync(path.join(__dirname, "scenarios/collections/collections.json"), "utf8"));
const results: { id: string; passed: boolean }[] = [];

describe("collections evals", () => {
  for (const s of scenarios) {
    it(s.id, () => {
      const ledger = s.entries.reduce((st, e, i) => appendEntry(st, {
        id: `${s.id}-e${i}`, shopId: "s1", customerId: e.customerId, kind: e.kind, amountPaise: e.amountPaise,
        reversesEntryId: null, confirmedByUser: true, billId: null, createdAt: e.createdAt, source: "text", note: null,
      }), emptyLedger());
      const customers = s.customers.map((c) => ({
        id: c.id, name: c.name, phone: c.phone,
        consent: c.consent ? { at: "2026-11-01T10:00:00+05:30", recordedBy: "m1" } : null,
        deletedAt: null,
      }));
      const p = planCollections(ledger, customers, { events: [] }, s.now);
      const got = { queue: p.queue.map((x) => x.customerId), noPhone: p.noPhone.map((x) => x.customerId), more: p.more };
      results.push({ id: s.id, passed: JSON.stringify(got) === JSON.stringify(s.expect) });
      expect(got).toEqual(s.expect);
    });
  }
});

afterAll(() => {
  const passed = results.filter((r) => r.passed).length;
  console.log(`\nEVAL ${passed}/${results.length} collections scenarios passed`);
});
