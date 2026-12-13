// `npm run eval` — K23 advisor scenarios: 30 fixed shops (10 archetypes in en, hinglish and hi). Each runs the rule
// floor with no model (the fake client is down), so the expected suggestion types are exact and need no network.
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { appendEntry, emptyLedger } from "../src/ledger/ledger";
import type { StoredEntry } from "../src/ledger/types";
import { addCommitment, emptyCommitments, setCommitmentStatus, type CommitmentState } from "../src/problems/commitments";
import { advise } from "../src/advisor/advise";
import { emptyMemory } from "../src/advisor/memory";
import { buildContextPack, nameLookup } from "../src/advisor/pack";
import { fakeClient } from "../src/model/client";
import type { Lang } from "../src/engine/types";

interface Scenario {
  id: string;
  lang: Lang;
  now: string;
  customers: { id: string; name: string; phone: string | null; consent: boolean }[];
  entries: { customerId: string; kind: StoredEntry["kind"]; amountPaise: number; createdAt: string }[];
  commitments: { label: string; amountPaise: number; dueDate: string; paid?: boolean }[];
  cash: { paise: number; asOf: string } | null;
  expect: { types: string[]; shown: number; more: number };
}

const scenarios: Scenario[] = JSON.parse(fs.readFileSync(path.join(__dirname, "scenarios/advisor/advisor.json"), "utf8"));
const results: { id: string; passed: boolean }[] = [];
const OWNER = { role: "owner" as const };

describe("advisor evals", () => {
  for (const s of scenarios) {
    it(s.id, async () => {
      const ledger = s.entries.reduce((st, e, i) => appendEntry(st, {
        id: `${s.id}-e${i}`, shopId: "s1", customerId: e.customerId, kind: e.kind, amountPaise: e.amountPaise,
        reversesEntryId: null, confirmedByUser: true, billId: null, createdAt: e.createdAt, source: "text", note: null,
      }), emptyLedger());
      const customers = s.customers.map((c) => ({
        id: c.id, name: c.name, phone: c.phone,
        consent: c.consent ? { at: "2026-11-01T10:00:00+05:30", recordedBy: "m1" } : null,
        deletedAt: null,
      }));
      let commitments: CommitmentState = emptyCommitments();
      s.commitments.forEach((c, i) => {
        const id = `${s.id}-k${i}`;
        commitments = addCommitment(OWNER, commitments, { label: c.label, amountPaise: c.amountPaise, dueDate: c.dueDate }, id, s.now, true);
        if (c.paid) commitments = setCommitmentStatus(OWNER, commitments, id, "paid", s.now);
      });
      const pack = buildContextPack(ledger, customers, [], commitments, { events: [] }, s.cash, s.now);
      const a = await advise({
        pack, names: nameLookup(customers), lang: s.lang, memory: emptyMemory(),
        client: fakeClient({ down: true }),
      });
      const got = {
        types: [...new Set(a.shown.map((x) => x.type))].sort(),
        shown: a.shown.length,
        more: a.more,
      };
      const ids = new Set(pack.facts.map((f) => f.id));
      const citesOnlyPackFacts = a.shown.every((x) => x.factIds.every((f) => ids.has(f)));
      const passed = citesOnlyPackFacts && JSON.stringify(got) === JSON.stringify(s.expect);
      results.push({ id: s.id, passed });
      expect(got).toEqual(s.expect);
      expect(citesOnlyPackFacts).toBe(true);
    });
  }
});

afterAll(() => {
  const passed = results.filter((r) => r.passed).length;
  console.log(`\nEVAL ${passed}/${results.length} advisor scenarios passed`);
});
