// K22 §4–§6 UI checks: the problem list and the five demo steps render from the detector output only.
import { describe, expect, it } from "vitest";
import type { Alert, Detection, ShortageShort } from "./detect";
import { demoStepsHtml, problemListHtml } from "./render";

const overdue = (i: number, severity: "watch" | "act" = "watch", customerId = `c${i}`): Alert => ({
  code: "overdue", id: `overdue:${customerId}`, severity, customerId, balancePaise: 30000 + i, daysSincePayment: 20, action: "draft_reminder",
});
const short: ShortageShort = {
  code: "cash_shortage", status: "short", id: "cash_shortage:2026-12-19", severity: "act", dueDate: "2026-12-19",
  needPaise: 2000000, commitmentIds: ["k1"], cashOnHandPaise: 500000, cashAsOf: "2026-12-16", cashStale: false,
  promisesPaise: 0, promiseCustomerIds: [], havePaise: 500000, shortfallPaise: 1500000, cover: [],
};
const names = new Map([["c0", "Mohan Lal"], ["c1", "Sharma ji"], ["cX", "<b>Geeta</b>"]]);
const det = (alerts: Alert[], hints: Detection["hints"] = []): Detection => ({ alerts, hints });
const FORBIDDEN = /\b(submitted|filed|approved|guaranteed)\b/i;

describe("K22 problem list (UI)", () => {
  it("shows at most 5 alerts and a count of the rest", () => {
    const html = problemListHtml(det([1, 2, 3, 4, 5, 6, 7].map((i) => overdue(i, "watch", `c${i}`))), names, "en");
    expect(html.match(/class="problem-row/g)?.length).toBe(5);
    expect(html).toContain("2 more alerts.");
  });

  it("gives each overdue row a draft button keyed to its customer, and no button on a shortage row", () => {
    const html = problemListHtml(det([overdue(0, "act"), short]), names, "en");
    expect(html).toContain('data-act="draft-reminder" data-id="c0"');
    expect(html.match(/data-act="draft-reminder"/g)?.length).toBe(1);
    expect(html).toContain('class="problem-row act"');
  });

  it("shows the shortage arithmetic from the Alert, and escapes names", () => {
    const html = problemListHtml(det([short, overdue(1, "watch", "cX")]), names, "en");
    expect(html).toContain("15,000");           // shortfall ₹15,000 formatted once
    expect(html).toContain("&lt;b&gt;Geeta&lt;/b&gt;");
    expect(html).not.toContain("<b>Geeta</b>");
  });

  it("shows the no-commitments hint when nothing is detected and no commitments exist", () => {
    const html = problemListHtml(det([], ["no_commitments"]), names, "hinglish");
    expect(html).toContain("Upcoming kharche daalein");
  });

  it("shows a calm line when there is nothing to report", () => {
    expect(problemListHtml(det([]), names, "en")).toContain("No problems right now.");
  });

  it("uses no forbidden word", () => {
    const html = problemListHtml(det([overdue(0), short]), names, "en") + demoStepsHtml({ salesPaise: 45000, detection: det([overdue(0), short]), names, lang: "en" });
    expect(html).not.toMatch(FORBIDDEN);
  });
});

describe("K22 demo steps (UI)", () => {
  it("renders the five steps in order", () => {
    const html = demoStepsHtml({ salesPaise: 45000, detection: det([]), names, lang: "en" });
    const titles = [...html.matchAll(/<strong>([^<]+)<\/strong>/g)].map((m) => m[1]);
    expect(titles).toEqual(["Morning briefing", "Ask", "Record", "Detect", "Act"]);
    expect(html.match(/class="demo-step"/g)?.length).toBe(5);
  });

  it("step 4 states the alert count and step 5 opens a draft for the top overdue customer only", () => {
    const withAlerts = demoStepsHtml({ salesPaise: 45000, detection: det([overdue(0), short]), names, lang: "en" });
    expect(withAlerts).toContain("2 alerts: cash short by ₹15,000 on 2026-12-19.");
    expect(withAlerts).toContain('data-act="draft-reminder" data-id="c0"');
    const none = demoStepsHtml({ salesPaise: 0, detection: det([]), names, lang: "en" });
    expect(none).toContain("No problems right now.");
    expect(none).not.toContain("draft-reminder");
  });
});
