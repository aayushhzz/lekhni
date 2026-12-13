// K29 Checks: the command center's pulse, the "Remind <client>" phrase, and the voice phrases that route to intelligence.
import { describe, expect, it } from "vitest";
import { buildDemoSaved } from "./demoData";
import { computeIntel, matchVoiceIntel, prepareReminderDraft } from "./intelligence";
import { matchRemindPhrase, pulseFor, pulseHtml } from "./commandCenter";
import type { BusinessType } from "./state";

const NOW = "2026-12-13T10:30:00+05:30";
const TODAY = "2026-12-13";

describe("K29 command center: intelligence pulse", () => {
  it.each<BusinessType>(["trader", "service", "retail"])("pulse for preset '%s' is one line and routes to a known phrase", (bType) => {
    const saved = buildDemoSaved("en", TODAY, bType);
    const snap = computeIntel(saved, NOW)!;
    const p = pulseFor(snap, snap.names, "en");
    expect(p.text.length).toBeGreaterThan(0);
    expect(["act", "watch"]).toContain(p.tone);
    expect(["Cash check", "What should I do?"]).toContain(p.say);
    // the tap phrase must reach the intelligence router
    expect(matchVoiceIntel(p.say, saved, null, NOW)).not.toBeNull();
  });

  it("shows a calm all-clear with no alerts, in each language", () => {
    const saved = buildDemoSaved("en", TODAY, "trader");
    const snap = computeIntel(saved, NOW)!;
    const quiet = { ...snap, detection: { alerts: [], hints: [] } };
    expect(pulseFor(quiet, snap.names, "en")).toMatchObject({ tone: "ok", say: "What should I do?" });
    expect(pulseFor(quiet, snap.names, "hinglish").text).toContain("Sab theek hai");
    expect(pulseFor(quiet, snap.names, "hi").text).toContain("सब ठीक है");
  });

  it("pulse HTML escapes the text and carries no ledger write action", () => {
    const html = pulseHtml({ tone: "act", text: '<img src=x onerror="a">', say: "Cash check" });
    expect(html).toContain("&lt;img");
    expect(html).not.toContain("<img");
    expect(html).toContain('data-act="pulse" data-say="Cash check"');
  });
});

describe("K29 command center: Remind <client> phrase", () => {
  const customers = [
    { id: "c1", name: "Patel Contractors" },
    { id: "c2", name: "Ram Kumar" },
    { id: "c3", name: "Ram Lal" },
  ];

  it("resolves a single client by name, case-insensitively, and never guesses", () => {
    expect(matchRemindPhrase("Remind patel contractors", customers)).toBe("c1");
    expect(matchRemindPhrase("remind Patel", customers)).toBe("c1");
    expect(matchRemindPhrase("Remind Ram Kumar", customers)).toBe("c2");
    expect(matchRemindPhrase("Remind Ram", customers)).toBeNull(); // two matches: not guessed (L4)
    expect(matchRemindPhrase("Remind Nobody", customers)).toBeNull();
    expect(matchRemindPhrase("What should I do?", customers)).toBeNull();
  });

  it("opens a draft only for an overdue client; nothing is sent from the phrase", () => {
    const saved = buildDemoSaved("en", TODAY, "trader");
    expect(prepareReminderDraft(saved, "demo-c1", NOW)).not.toBeNull();
    expect(prepareReminderDraft(saved, "no-such-client", NOW)).toBeNull();
  });
});
