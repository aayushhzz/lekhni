// K23 §11-12: the advisor card renders suggestions only, and writes nothing.
import { describe, expect, it } from "vitest";
import type { Advice } from "../advisor/advise";
import type { Suggestion } from "../advisor/rules";
import { advisorCardHtml } from "./intelligence";

const sug = (n: number, reason = `Sugestion ${n}`): Suggestion => ({
  id: `s${n}`,
  type: "remind",
  factIds: [`overdue:cust_${n}`],
  reason,
  action: { opens: "k21_draft", params: { customerId: `cust_${n}` } },
  priority: 2,
} as Suggestion);

const advice = (over: Partial<Advice> = {}): Advice => ({ mode: "basic", shown: [], more: 0, dropped: 0, ...over });

const dataActs = (html: string) => [...html.matchAll(/data-act="([^"]+)"/g)].map((m) => m[1]);

describe("advisor card (K23 §11-12)", () => {
  it("U1: lists at most three suggestions, each with a type, reason, action and dismiss, and the count of the rest", () => {
    const html = advisorCardHtml(advice({ shown: [sug(1), sug(2), sug(3)], more: 2 }), false);
    expect(html.match(/<li class="advisor-item"/g)?.length).toBe(3);
    expect(html).toContain("remind");
    expect(html).toContain("Sugestion 2");
    expect(html.match(/data-act="advisor-act"/g)?.length).toBe(3);
    expect(html.match(/data-act="advisor-dismiss"/g)?.length).toBe(3);
    expect(html).toContain("+2 more");
  });

  it("U1: shows no count line when nothing is left over", () => {
    const html = advisorCardHtml(advice({ shown: [sug(1)], more: 0 }), false);
    expect(html).not.toContain("advisor-more");
  });

  it("U2: basic mode says Verified Rules and names no model; model mode names the model; loading says Reasoning", () => {
    const basic = advisorCardHtml(advice({ mode: "basic" }), false);
    expect(basic).toContain("Verified Rules");
    expect(basic).not.toContain("deepseek");

    const model = advisorCardHtml(advice({ mode: "model" }), false);
    expect(model).toContain("AI · deepseek-r1:8b");
    expect(model).not.toContain("Verified Rules");

    expect(advisorCardHtml(advice({ mode: "model" }), true)).toContain("Reasoning…");
  });

  it("U3: with no suggestions the card says All caught up and lists nothing", () => {
    const html = advisorCardHtml(advice({ shown: [] }), false);
    expect(html).toContain("All caught up");
    expect(html).not.toContain("advisor-list");
  });

  it("U4: the card's buttons use only advisor-act, advisor-dismiss and advisor-refresh", () => {
    const html = advisorCardHtml(advice({ shown: [sug(1), sug(2)], more: 1 }), false);
    const acts = dataActs(html);
    expect(acts.length).toBeGreaterThan(0);
    for (const a of acts) expect(["advisor-act", "advisor-dismiss", "advisor-refresh"]).toContain(a);
  });

  it("U5: a reason with markup is shown as text, not as HTML", () => {
    const html = advisorCardHtml(advice({ shown: [sug(1, `<img src=x onerror="alert(1)"> ₹100`)] }), false);
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;img");
  });
});
