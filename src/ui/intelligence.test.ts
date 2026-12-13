// Unit tests for SMB presets, demo datasets, and financial intelligence rendering.
import { describe, expect, it } from "vitest";
import { checkBillNumbers, checkBills, checkLedger } from "../ledger/invariants";
import { buildDemoSaved } from "./demoData";
import { computeIntel, matchVoiceIntel, prepareReminderDraft, presetSwitcherHtml } from "./intelligence";
import type { BusinessType } from "./state";

const NOW = "2026-12-13T10:30:00+05:30";
const TODAY = "2026-12-13";

describe("SMB Presets & Financial Intelligence", () => {
  it.each<BusinessType>(["trader", "service", "retail"])(
    "buildDemoSaved('%s') passes all ledger invariants and fires intelligence",
    (bType) => {
      const saved = buildDemoSaved("en", TODAY, bType);
      const s = saved.session!;
      expect(s).toBeTruthy();
      expect(saved.businessType).toBe(bType);

      expect(checkLedger([], s.ledger.entries)).toEqual([]);
      expect(checkBills(s.ledger.bills, s.ledger.entries)).toEqual([]);
      expect(checkBillNumbers(s.ledger.bills.map((b) => b.number))).toEqual([]);

      const snap = computeIntel(saved, NOW);
      expect(snap).not.toBeNull();
      expect(snap!.briefing.totalOutstandingPaise).toBeGreaterThan(0);
      expect(snap!.detection.alerts.some((a) => a.code === "cash_shortage")).toBe(true);
      expect(snap!.detection.alerts.some((a) => a.code === "overdue")).toBe(true);
      expect(snap!.fallbackAdvice.shown.length).toBeGreaterThan(0);
    },
  );

  it("prepareReminderDraft builds WhatsApp & UPI reminder only for consented overdue clients", () => {
    const saved = buildDemoSaved("en", TODAY, "trader");
    const draft = prepareReminderDraft(saved, "demo-c1", NOW);
    expect(draft).not.toBeNull();
    expect(draft!.customerName).toBe("Patel Contractors");
    expect(draft!.waUrl).toContain("https://wa.me/");
    expect(draft!.text).toContain("mehtaelectricals%40upi");
  });

  it("presetSwitcherHtml marks the active business type", () => {
    const html = presetSwitcherHtml("service");
    expect(html).toContain('data-preset="service" aria-pressed="true"');
    expect(html).toContain('data-preset="trader" aria-pressed="false"');
  });

  it("matchVoiceIntel routes briefing, cash check, and advisor voice commands", () => {
    const saved = buildDemoSaved("en", TODAY, "trader");
    expect(matchVoiceIntel("Morning briefing", saved, null, NOW)?.kind).toBe("briefing");
    expect(matchVoiceIntel("Cash check", saved, null, NOW)?.kind).toBe("cash");
    const adv = matchVoiceIntel("What should I do?", saved, null, NOW);
    expect(adv?.kind).toBe("advise");
    expect(adv?.spoken.length).toBeGreaterThan(10);
    const rem = matchVoiceIntel("Remind Patel Contractors", saved, null, NOW);
    expect(rem?.kind).toBe("remind");
    if (rem?.kind === "remind") {
      expect(rem.draft.customerName).toBe("Patel Contractors");
      expect(rem.draft.waUrl).toContain("https://wa.me/");
    }
  });
});
