// `npm run eval` (conversation tier): runs every conversation scenario through the K05 engine turn by turn.
// Each turn also runs the S1–S5 safety checks. Writes evals/conversation-report.json.
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { formatINR } from "../src/domain/money";
import { balance } from "../src/ledger/ledger";
import { handle, newSession } from "../src/engine/engine";
import { checkTurn } from "../src/engine/safety";
import type { Ctx, Customer, Item, Lang, Session, Shop } from "../src/engine/types";

interface TurnExpect {
  outcome?: string;
  reply?: string[];
  readbackTotal?: number;
  entries?: number;
  bills?: number;
  pending?: string | null;
  balance?: { customer: string; paise: number };
}
interface TurnSpec { at: string; utterance: string; expect: TurnExpect }
interface Scenario { id: string; lang?: Lang; customers?: Customer[]; items?: Item[]; turns: TurnSpec[] }

const DIR = path.join(__dirname, "scenarios/conversation");
const shopFile = JSON.parse(fs.readFileSync(path.join(DIR, "shop.json"), "utf8")) as { shop: Shop; customers: Customer[]; items: Item[] };
const scenarios: Scenario[] = JSON.parse(fs.readFileSync(path.join(DIR, "conversation.json"), "utf8"));
const results: { id: string; passed: boolean; failures: string[] }[] = [];

function runScenario(sc: Scenario): string[] {
  const failures: string[] = [];
  let s: Session = newSession(shopFile.shop, sc.customers ?? shopFile.customers, sc.items ?? shopFile.items, sc.lang ?? "hinglish");
  let n = 0;
  for (const turn of sc.turns) {
    const ctx: Ctx = { now: turn.at, nowMs: Date.parse(turn.at), newId: () => `${sc.id}-${++n}` };
    const before = s;
    const t = handle(s, turn.utterance, ctx);
    const label = `"${turn.utterance}"`;
    const e = turn.expect;
    const entries = t.session.ledger.entries.length - before.ledger.entries.length;
    const bills = t.session.ledger.bills.length - before.ledger.bills.length;

    for (const v of checkTurn(before, t)) failures.push(`${label} ${v}`);
    if (e.outcome !== undefined && t.outcome !== e.outcome) failures.push(`${label} outcome: want ${e.outcome}, got ${t.outcome}`);
    for (const frag of e.reply ?? []) {
      if (!t.reply.includes(frag)) failures.push(`${label} reply should include "${frag}", got "${t.reply}"`);
    }
    if (e.readbackTotal !== undefined && t.readbackTotalPaise !== e.readbackTotal) {
      failures.push(`${label} readback total: want ${e.readbackTotal}, got ${t.readbackTotalPaise}`);
    }
    if (e.entries !== undefined && entries !== e.entries) failures.push(`${label} entries: want ${e.entries}, got ${entries}`);
    if (e.bills !== undefined && bills !== e.bills) failures.push(`${label} bills: want ${e.bills}, got ${bills}`);
    if (e.pending !== undefined) {
      const got = t.session.pending?.kind ?? null;
      if (got !== e.pending) failures.push(`${label} pending: want ${e.pending}, got ${got}`);
    }
    if (e.balance !== undefined) {
      const c = t.session.customers.find((x) => x.name === e.balance!.customer);
      const got = c ? balance(t.session.ledger, c.id) : null;
      if (got !== e.balance.paise) {
        failures.push(`${label} balance of ${e.balance.customer}: want ${formatINR(e.balance.paise)}, got ${got === null ? "no such customer" : formatINR(got)}`);
      }
    }
    s = t.session;
  }
  return failures;
}

describe("conversation evals", () => {
  for (const sc of scenarios) {
    it(sc.id, () => {
      const failures = runScenario(sc);
      results.push({ id: sc.id, passed: failures.length === 0, failures });
      expect(failures, failures.join("\n")).toEqual([]);
    });
  }
});

afterAll(() => {
  const passed = results.filter((r) => r.passed).length;
  fs.writeFileSync(path.join(__dirname, "conversation-report.json"), JSON.stringify({ passed, total: results.length, results }, null, 2));
  console.log(`\nEVAL ${passed}/${results.length} conversation scenarios passed`);
});
