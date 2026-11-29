// Manual live check of the local model (Ollama on localhost). Skipped unless OLLAMA_LIVE=1, so `npm test` and
// `npm run eval` never call a model. Prints the model used and the response time.
import { describe, expect, it } from "vitest";
import { ollamaClient } from "../../src/model/client";
import { ROUTES, TASKS, resolveModel } from "../../src/model/routing";
import { taskTransport } from "../../src/model/transport";
import { aiInterpreterFromEnv, AI_PROVIDER_ENV } from "../../src/intent/ai";
import { REPLY_SCHEMA } from "../../src/intent/ollama";
import { gate } from "../../src/intent/gate";
import { ACTIONS } from "../../src/intent/types";
import { interpretChat } from "../../src/model/chat";

const LIVE = process.env.OLLAMA_LIVE === "1";

describe.skipIf(!LIVE)("ollama live (localhost)", () => {
  it("every route resolves to an installed model, and a label call answers in the gate's shape", async () => {
    const client = ollamaClient({ timeoutMs: 60000 });
    const installed = await client.installed();
    for (const t of TASKS) expect(resolveModel(t, installed), `route ${t}`).not.toBeNull();
    console.log(`INSTALLED ${installed.join(", ")}`);

    const started = Date.now();
    const ai = aiInterpreterFromEnv({ [AI_PROVIDER_ENV]: "ollama" }, undefined, taskTransport(client, "intent", REPLY_SCHEMA));
    const raw = (await ai!.propose("mujhe woh udhaar wali kitaab dikhao", ACTIONS)) as Record<string, unknown> | null;
    const ms = Date.now() - started;
    const g = gate({ action: raw?.action, view: raw?.view, confidence: raw?.confidence, source: "ai" }, { mode: "propose", utterance: "mujhe woh udhaar wali kitaab dikhao" });
    console.log(`MODEL ${ROUTES.intent.model} label in ${ms} ms: ${JSON.stringify(raw)} gate=${g.ok ? "accept" : g.reason}`);
    expect(raw?.action).toBe("navigate");
    expect(raw?.view).toBe("khata");
  }, 120000);

  it("chat restatement on the chat route: a reply that passes the provenance check and gate, or the parser fallback", async () => {
    const client = ollamaClient({ timeoutMs: 60000 });
    const started = Date.now();
    const r = await interpretChat("Gupta ji ka hisaab batao", client, "hinglish");
    console.log(`MODEL ${ROUTES.chat.model} chat in ${Date.now() - started} ms: source=${r.source} intent=${r.command.intent} line=${r.line ?? "-"}`);
    expect(r.line).toBeNull();
  }, 120000);
});
