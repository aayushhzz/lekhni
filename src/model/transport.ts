// Adapts a ModelClient to the intent layer's AiTransport, so the action labeller (src/intent/ai.ts) runs on the routed model.
// Checks the server's installed list on every call (a local GET, cheap) so a model pulled or removed is seen at once.
import type { AiTransport } from "../intent/ai";
import { ModelUnavailable, type ModelClient } from "./client";
import { resolveModel, ROUTES, type ModelTask } from "./routing";

export function taskTransport(client: ModelClient, task: ModelTask, schema?: object): AiTransport {
  return {
    async complete(system, user) {
      const model = resolveModel(task, await client.installed(ROUTES[task].timeoutMs));
      if (model === null) throw new ModelUnavailable(`model: no installed model for ${task}`);
      const r = ROUTES[task];
      return client.chat({
        model,
        system,
        user,
        schema,
        timeoutMs: r.timeoutMs,
        think: r.think,
        numPredict: r.numPredict,
      });
    },
  };
}
