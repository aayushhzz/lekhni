import { describe, expect, it, vi } from "vitest";
import { PROVIDER_CALL_CAP, providerBudget } from "./provider";

describe("opt-in provider evals (K13 §7)", () => {
  it("are off by default and refuse to call", async () => {
    const log = vi.fn();
    const b = providerBudget({}, log);
    expect(b.enabled).toBe(false);
    await expect(b.call("speech", 10, async () => "x")).rejects.toThrow(/EVAL_PROVIDER=1/);
    expect(b.calls).toBe(0);
    expect(log).not.toHaveBeenCalled();
  });

  it("are off unless EVAL_PROVIDER is exactly 1", () => {
    expect(providerBudget({ EVAL_PROVIDER: "true" }).enabled).toBe(false);
    expect(providerBudget({ EVAL_PROVIDER: "" }).enabled).toBe(false);
  });

  it("cap at 20 calls and print the cost of each call", async () => {
    const log = vi.fn();
    const b = providerBudget({ EVAL_PROVIDER: "1" }, log);
    expect(PROVIDER_CALL_CAP).toBe(20);
    for (let i = 0; i < 20; i++) await b.call(`call ${i}`, 5, async () => i);
    expect(b.calls).toBe(20);
    expect(b.spentPaise).toBe(100);
    expect(log).toHaveBeenCalledTimes(20);
    expect(log.mock.calls[19][0]).toContain("20/20");
    await expect(b.call("one too many", 5, async () => 0)).rejects.toThrow(/cap of 20/);
    expect(b.calls).toBe(20);
  });
});
