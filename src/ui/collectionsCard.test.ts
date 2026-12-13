// K21 §1 A2, §5, §3 (auto-close) for the briefing screen: the card, the two owner taps, and the notices.
import { describe, expect, it, vi } from "vitest";
import { appendEntry, emptyLedger } from "../ledger/ledger";
import type { LedgerState, StoredEntry } from "../ledger/types";
import { formatINR } from "../domain/money";
import { next, project, type CollectionsState } from "../collections/state";
import type { Actor } from "../auth/writes";
import type { Saved } from "./state";
import type { Session } from "../engine/types";
import { autoCloseSaved, collectionsCardHtml, prepareCollectionItem, shareCollectionReminder, shareNotice } from "./collectionsCard";

const NOW = "2026-12-13T10:00:00+05:30";
const DAY = 86_400_000;
const ago = (k: number) => new Date(Date.parse(NOW) - k * DAY).toISOString();
const ACTOR: Actor = { memberId: "owner", shopId: "s1", role: "owner" };
const CONSENT = { at: "2026-11-01T10:00:00+05:30", recordedBy: "owner" };
const PHONE = "+919812345678"; // invented test number
const FORBIDDEN = /\b(submitted|filed|approved|guaranteed|loan|legal|court|police|penalty|interest)\b/i;

let n = 0;
function entry(p: Partial<StoredEntry> & Pick<StoredEntry, "kind" | "amountPaise" | "createdAt" | "customerId">): StoredEntry {
  n += 1;
  return { id: `u${n}`, shopId: "s1", reversesEntryId: null, confirmedByUser: true, billId: null, source: "text", note: null, ...p };
}
const ledgerOf = (entries: StoredEntry[]): LedgerState => entries.reduce((s, e) => appendEntry(s, e), emptyLedger());

const rec = (id: string, name: string, consent: boolean) => ({
  id, shopId: "s1", name, phone: consent ? PHONE : null, consent: consent ? CONSENT : null, deletedAt: null,
  source: "typed" as const, aliases: [], contactRef: null, whatsappOptIn: null,
});

/** Two overdue customers: c1 has consent and a phone, c2 has neither. Both owe Rs 600 given 73 days ago. */
function savedWith(reminders: CollectionsState = { events: [] }, extra: LedgerState["entries"] = []): Saved {
  const ledger = ledgerOf([
    entry({ kind: "credit_sale", amountPaise: 60000, createdAt: ago(73), customerId: "c1" }),
    entry({ kind: "credit_sale", amountPaise: 60000, createdAt: ago(73), customerId: "c2" }),
    ...extra,
  ]);
  const session = {
    shop: { id: "s1" }, ledger, customers: [{ id: "c1", name: "Test One" }, { id: "c2", name: "Test Two" }],
    items: [], lang: "hinglish",
  } as unknown as Session;
  return {
    session,
    profile: { name: "Test Kirana", address: "", phone: "", gstin: null, stateCode: null, upiId: null },
    customerRecords: [rec("c1", "Test One", true), rec("c2", "Test Two", false)],
    reminders,
  };
}

describe("K21 briefing card: the owner's two taps", () => {
  it("lists the customers to remind, the no-phone list, and the weekly line; no phone number in the HTML", () => {
    const html = collectionsCardHtml(savedWith(), NOW, "hinglish");
    expect(html).toContain("1 logon ko yaad dilana hai");
    expect(html).toContain('data-act="collections-prepare" data-id="c1"');
    expect(html).not.toContain('data-id="c2" data-act="collections-prepare"');
    expect(html).toContain("Phone nahi hai");
    expect(html).toContain('data-act="customer" data-id="c2"');
    expect(html).toContain("Is hafte 0 yaad dilaye");
    expect(html).not.toContain(PHONE);
    expect(html).not.toMatch(FORBIDDEN);
  });

  it("the first tap queues and approves the reminder: nothing is shared, the row shows Bhejo", () => {
    const s = savedWith();
    const after = prepareCollectionItem(ACTOR, s, "c1", NOW);
    expect(after).not.toBeNull();
    const r = project(after!)[0];
    expect(r.customerId).toBe("c1");
    expect(r.status).toBe("approved");
    expect(r.shareAt).toBeNull();
    const html = collectionsCardHtml({ ...s, reminders: after! }, NOW, "hinglish");
    expect(html).toContain('data-act="collections-share"');
    expect(html).not.toContain('data-act="collections-prepare"');
  });

  it("no consent: the first tap does nothing and nothing is queued", () => {
    expect(prepareCollectionItem(ACTOR, savedWith(), "c2", NOW)).toBeNull();
  });

  it("the second tap opens the share sheet once, with the balance from the ledger, and marks the reminder shared", async () => {
    const s = savedWith();
    const prepared = prepareCollectionItem(ACTOR, s, "c1", NOW)!;
    const remId = project(prepared)[0].id;
    const share = vi.fn(async (_d: { text: string }) => {});
    const out = await shareCollectionReminder(ACTOR, { ...s, reminders: prepared }, remId, NOW, { share, copy: vi.fn(async () => {}) });
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0][0].text).toContain(formatINR(60000));
    expect(out?.result).toBe("shared");
    expect(project(out!.state)[0].status).toBe("shared");
  });

  it("share is refused for a reminder that is not approved, and the share sheet does not open", async () => {
    const s = savedWith();
    const share = vi.fn(async (_d: { text: string }) => {});
    const out = await shareCollectionReminder(ACTOR, s, "rem-missing", NOW, { share, copy: vi.fn(async () => {}) });
    expect(out).toBeNull();
    expect(share).not.toHaveBeenCalled();
  });

  it("notices carry no forbidden words, and a cancelled share is quiet", () => {
    expect(shareNotice("cancelled")).toBeNull();
    for (const r of ["shared", "copied", "share_failed_copied", "copy_failed", "dropped"] as const) {
      const notice = shareNotice(r);
      expect(notice?.text).toBeTruthy();
      expect(notice!.text).not.toMatch(FORBIDDEN);
    }
  });
});

describe("K21 §3 auto-close on the briefing screen", () => {
  it("a paid_claimed reminder with a later payment is closed; otherwise null is returned", () => {
    const base = savedWith();
    const shared = next(next(next(
      { events: [] }, { type: "queue", reminderId: "rem-1", customerId: "c1", level: 1 }, ago(20)),
      { type: "approve", reminderId: "rem-1" }, ago(20)),
      { type: "share", reminderId: "rem-1" }, ago(3));
    const claimed = next(shared, { type: "paid_claim", reminderId: "rem-1", reason: "said they paid" }, ago(3));
    expect(autoCloseSaved({ ...base, reminders: claimed }, NOW)).toBeNull();

    const paid = savedWith(claimed, [entry({ kind: "payment", amountPaise: -60000, createdAt: ago(1), customerId: "c1" })]);
    const closed = autoCloseSaved(paid, NOW);
    expect(closed).not.toBeNull();
    expect(project(closed!.reminders!)[0].status).toBe("closed");
    expect(autoCloseSaved(closed!, NOW)).toBeNull();
  });
});
