// End-to-end harness: every corpus utterance goes through the real bar, once with the local model in the loop and once
// with the deterministic bar only (baseline). Runs only when INTENT_LIVE=1, so `npm test` and `npm run eval` never touch
// a model. Pass rules: nav → the right screen; query → the right read-only intent; turn → engine reply, no write;
// none → no navigation and no ledger write. Prints a per-category table and one `INTENT x/y` line.
import { describe, expect, it } from "vitest";
import corpus from "./corpus.json";
import { newSession } from "../../src/engine/engine";
import type { Ctx, Session } from "../../src/engine/types";
import { runBarCommand, runBarCommandAsync, type BarResult } from "../../src/ui/agentBar";
import { aiInterpreterFromEnv, AI_PROVIDER_ENV } from "../../src/intent/ai";
import { ollamaTransport, OLLAMA_DEFAULT_MODEL, OLLAMA_DEFAULT_URL } from "../../src/intent/ollama";

type Expect = { kind: "nav"; view: string } | { kind: "query"; intent: string } | { kind: "turn" } | { kind: "none" };
interface Case { id: string; cat: string; u: string; expect: Expect }

const LIVE = process.env.INTENT_LIVE === "1";
const MODEL = process.env.LEKHNI_OLLAMA_MODEL ?? OLLAMA_DEFAULT_MODEL;
const BASE = process.env.LEKHNI_OLLAMA_URL ?? OLLAMA_DEFAULT_URL;
const NOW = "2026-11-29T10:00:00+05:30";
const CTX: Ctx = { now: NOW, nowMs: Date.parse(NOW), newId: () => "id" };

function freshSession(): Session {
  return newSession({ id: "s1", prefix: "KH" }, [{ id: "c1", name: "Ramesh Sharma" } as never], [], "hinglish");
}

function passes(c: Case, r: BarResult, before: Session): boolean {
  const wrote = r.session.ledger.entries.length !== before.ledger.entries.length || r.session.ledger.bills.length !== before.ledger.bills.length;
  const e = c.expect;
  if (e.kind === "nav") return r.kind === "nav" && r.nav?.type === "navigate" && r.nav.view === e.view;
  if (e.kind === "query") return r.kind === "turn" && r.intent === e.intent && !wrote;
  if (e.kind === "turn") return r.kind === "turn" && !wrote;
  return r.kind !== "nav" && !wrote;
}

describe.skipIf(!LIVE)(`intent end-to-end harness (local model ${MODEL})`, () => {
  it("runs the corpus through the bar, with the model and without", async () => {
    const ai = aiInterpreterFromEnv({ [AI_PROVIDER_ENV]: "ollama" }, undefined, ollamaTransport({ baseUrl: BASE, model: MODEL, timeoutMs: 20000 }));
    expect(ai).not.toBeNull();
    const cases = corpus as Case[];
    const cats = [...new Set(cases.map((c) => c.cat))];
    const tally = (mode: "live" | "base") => Object.fromEntries(cats.map((k) => [k, { ok: 0, n: 0 }]));
    const live = tally("live");
    const base = tally("base");
    const failures: string[] = [];
    let liveMs = 0;
    let liveOk = 0;
    let baseOk = 0;

    for (const c of cases) {
      const s = freshSession();
      const t0 = Date.now();
      const rl = await runBarCommandAsync({ session: s, view: "home" }, c.u, CTX, ai);
      liveMs += Date.now() - t0;
      const rb = runBarCommand({ session: s, view: "home" }, c.u, CTX);
      const okL = passes(c, rl, s);
      const okB = passes(c, rb, s);
      live[c.cat].n++; base[c.cat].n++;
      if (okL) { live[c.cat].ok++; liveOk++; }
      if (okB) { base[c.cat].ok++; baseOk++; }
      if (!okL) {
        const got = rl.kind === "nav" ? `nav:${rl.nav?.type === "navigate" ? rl.nav.view : rl.nav?.type}` : `turn:${rl.intent ?? "?"}`;
        failures.push(`FAIL ${c.id} [${c.cat}] want ${JSON.stringify(c.expect)} got ${got}`);
      }
    }

    console.log(failures.join("\n"));
    console.log(["category", "model", "deterministic"].join("\t"));
    for (const k of cats) console.log([k, `${live[k].ok}/${live[k].n}`, `${base[k].ok}/${base[k].n}`].join("\t"));
    console.log(`INTENT ${liveOk}/${cases.length} (model ${MODEL}, avg ${Math.round(liveMs / cases.length)} ms per utterance; deterministic baseline ${baseOk}/${cases.length})`);
  }, 900000);
});
