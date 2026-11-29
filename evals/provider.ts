// Opt-in provider evals (K13 §7). Off by default. Enabled only with EVAL_PROVIDER=1, capped at 20 calls, and each call prints its cost.
// No provider is wired in yet: this guard is what any future provider-calling eval must go through.
export const PROVIDER_CALL_CAP = 20;

export interface ProviderBudget {
  readonly enabled: boolean;
  readonly calls: number;
  readonly spentPaise: number;
  call<T>(label: string, costPaise: number, fn: () => Promise<T>): Promise<T>;
}

export function providerBudget(env: Record<string, string | undefined> = process.env, log: (line: string) => void = console.log): ProviderBudget {
  const enabled = env.EVAL_PROVIDER === "1";
  let calls = 0;
  let spentPaise = 0;
  return {
    enabled,
    get calls() {
      return calls;
    },
    get spentPaise() {
      return spentPaise;
    },
    call(label, costPaise, fn) {
      if (!enabled) return Promise.reject(new Error("provider evals are off. Set EVAL_PROVIDER=1 to run them."));
      if (calls >= PROVIDER_CALL_CAP) {
        return Promise.reject(new Error(`provider call cap of ${PROVIDER_CALL_CAP} reached; refusing ${label}`));
      }
      calls++;
      spentPaise += costPaise;
      log(`[provider] call ${calls}/${PROVIDER_CALL_CAP} ${label}: cost ${costPaise} paise (total ${spentPaise} paise)`);
      return fn();
    },
  };
}
