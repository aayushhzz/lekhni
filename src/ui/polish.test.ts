// K17 §2.1, §2.3, §2.4, §3.2, §3.3, §3.4, §4.1, §4.2, §6.1. Pure checks for the polish items.
import { describe, expect, it } from "vitest";
import { NoticeQueue, INFO_FADE_MS, MAX_NOTICES } from "./notices";
import { PENDING_ACTIONS, pendingExpired, similarItemNames } from "./pendingActions";
import { billActionGroups } from "./billActions";
import { syncChipText } from "./syncChip";
import { LABELS, label, type LabelKey } from "./labels";
import { khataFilter, phoneOf, removePhoneFromRecords, renameOutcome, savePhoneOutcome, upsertRecord, withLedgerVisit } from "./customerRules";
import { savePhone } from "../consent/consent";
import { TEN_MINUTES_MS, type Customer, type PendingBody } from "../engine/types";
import type { Actor } from "../auth/writes";
import type { CustomerRecord } from "../shop/shop";
import type { Lang } from "../engine/types";

const LANGS: Lang[] = ["hi", "hinglish", "en"];
const owner: Actor = { memberId: "m-1", shopId: "shop-1", role: "owner" };
const c = (id: string, name: string, extra: Partial<Customer> = {}): Customer =>
  ({ id, name, phoneLast4: null, lastVisit: null, aliases: [], ...extra });

describe("K17 §3.2 notice queue", () => {
  it("keeps at most three lines, oldest out first", () => {
    const q = new NoticeQueue();
    for (let i = 1; i <= MAX_NOTICES + 1; i++) q.push(`line ${i}`, "info", 0);
    expect(q.list().map((n) => n.text)).toEqual(["line 2", "line 3", "line 4"]);
    expect(q.latest()?.text).toBe("line 4");
  });

  it("fades info lines after the fade time and keeps errors until dismissed", () => {
    const q = new NoticeQueue();
    q.push("saved", "info", 0);
    const err = q.push("share failed", "error", 0);
    q.expire(INFO_FADE_MS - 1);
    expect(q.list().length).toBe(2);
    q.expire(INFO_FADE_MS + 1);
    expect(q.list().map((n) => n.type)).toEqual(["error"]);
    expect(q.dismiss(err)).toBe(true);
    expect(q.dismiss(err)).toBe(false);
    expect(q.list()).toEqual([]);
  });

  it("clear() empties the queue", () => {
    const q = new NoticeQueue();
    q.push("a", "warn");
    q.clear();
    expect(q.latest()).toBeNull();
  });
});

describe("K17 §4.1 and §4.2 pending states", () => {
  const kinds = Object.keys(PENDING_ACTIONS) as PendingBody["kind"][];

  it("every pending state has at least one one-tap action", () => {
    for (const k of kinds) expect(PENDING_ACTIONS[k].length, k).toBeGreaterThan(0);
  });

  it("every one-tap label exists in Hindi, Hinglish and English", () => {
    for (const k of kinds) {
      for (const key of PENDING_ACTIONS[k] as LabelKey[]) {
        for (const lang of LANGS) expect(label(lang, key), `${k}/${key}/${lang}`).not.toBe("");
      }
    }
  });

  it("an unknown item offers Haan, Nahi and Cancel, plus similar shop items to pick", () => {
    expect(PENDING_ACTIONS.new_item).toEqual(["haan", "nahi", "cancel_action"]);
    const shop = [{ name: "atta" }, { name: "aloo" }, { name: "dal" }];
    expect(similarItemNames("aaloo", shop)).toEqual([]);
    expect(similarItemNames("alo", shop)).toEqual(["aloo"]);
    expect(similarItemNames("kaju", shop)).toEqual([]);
    expect(similarItemNames("al", shop)).toEqual([]);
  });

  it("an open question is expired only after ten minutes", () => {
    expect(pendingExpired({ asOfMs: 0 }, TEN_MINUTES_MS)).toBe(false);
    expect(pendingExpired({ asOfMs: 0 }, TEN_MINUTES_MS + 1)).toBe(true);
  });

  it("the expiry words exist in every language", () => {
    for (const lang of LANGS) {
      expect(label(lang, "samay_khatam")).not.toBe("");
      expect(label(lang, "dobara_bolein")).not.toBe("");
    }
  });
});

describe("K17 §3.3 header sync chip", () => {
  it("says saved on the phone when nothing is pending, never backed up", () => {
    expect(syncChipText("hinglish", { status: "idle", pending: 0 }, "x")).toBe("Phone par saved");
    for (const lang of LANGS) expect(syncChipText(lang, { status: "idle", pending: 0 }, "x")).not.toMatch(/backup|back up/i);
  });

  it("shows syncing and offline with the pending count", () => {
    expect(syncChipText("hinglish", { status: "syncing", pending: 2 }, "x")).toBe("Sync ho raha hai");
    expect(syncChipText("hinglish", { status: "offline", pending: 3 }, "x")).toBe("Offline — 3 baaki");
    expect(syncChipText("en", { status: "offline", pending: 3 }, "x")).toBe("Offline — 3 waiting");
  });

  it("shows the error text when sync fails with entries pending", () => {
    expect(syncChipText("en", { status: "error", pending: 1 }, "Sync error, retry")).toBe("Sync error, retry");
  });
});

describe("K17 §3.4 empty states", () => {
  it("empty-state labels exist in all three languages", () => {
    const keys: LabelKey[] = ["empty_khata", "empty_search", "empty_bills", "empty_today", "sale_btn"];
    for (const k of keys) for (const lang of LANGS) expect(LABELS[k][lang], k).not.toBe("");
  });
});

describe("K17 §6.1 bill actions", () => {
  it("an issued bill with a consented phone and UPI shows share, pay and cancel", () => {
    const groups = billActionGroups({ issued: true, hasPhone: true, hasUpi: true });
    expect(groups.map((g) => g.group)).toEqual(["share", "pay", "cancel"]);
    expect(groups[0].actions).toEqual(["pdf", "whatsapp", "copy", "share"]);
  });

  it("no phone means no WhatsApp; no UPI means no pay group", () => {
    const groups = billActionGroups({ issued: true, hasPhone: false, hasUpi: false });
    expect(groups[0].actions).not.toContain("whatsapp");
    expect(groups.map((g) => g.group)).toEqual(["share", "cancel"]);
  });

  it("a cancelled bill keeps only the PDF", () => {
    expect(billActionGroups({ issued: false, hasPhone: true, hasUpi: true })).toEqual([{ group: "share", actions: ["pdf"] }]);
  });
});

describe("K17 §2.4 khata filter and search", () => {
  const bal: Record<string, number> = { a: 500, b: -200, c: 0, d: 300 };
  const list = [
    c("a", "Ramesh", { lastVisit: "2026-12-13" }),
    c("b", "Sharma ji", { aliases: ["Sharmaji"], phoneLast4: "3210" }),
    c("c", "Gupta"),
    c("d", "Mohan", { lastVisit: "2026-12-13" }),
  ];
  const run = (chip: "all" | "due" | "adv" | "today", q = "") => khataFilter(list, (id) => bal[id], chip, q, "2026-12-13").map((r) => r.customer.id);

  it("sorts by balance due, biggest first", () => {
    expect(run("all")).toEqual(["a", "d", "c", "b"]);
  });

  it("filter chips: Baaki, Advance and Aaj", () => {
    expect(run("due")).toEqual(["a", "d"]);
    expect(run("adv")).toEqual(["b"]);
    expect(run("today")).toEqual(["a", "d"]);
  });

  it("Aaj counts a customer with a ledger entry today, not only a stored lastVisit", () => {
    const entries = [{ customerId: "b", createdAt: "2026-12-13T05:00:00Z" }] as never;
    const l = withLedgerVisit(list, entries);
    expect(khataFilter(l, (id) => bal[id], "today", "", "2026-12-13").map((r) => r.customer.id)).toEqual(["a", "d", "b"]);
  });

  it("search matches name, alias and the last four digits", () => {
    expect(run("all", "ramesh")).toEqual(["a"]);
    expect(run("all", "sharmaji")).toEqual(["b"]);
    expect(run("all", "3210")).toEqual(["b"]);
    expect(run("all", "nobody")).toEqual([]);
  });
});

describe("K17 §2.3 rename", () => {
  it("keeps the id and adds the old name as an alias", () => {
    const out = renameOutcome(c("a", "Ramsh"), " Ramesh ");
    expect(out).toMatchObject({ kind: "renamed", customer: { id: "a", name: "Ramesh", aliases: ["Ramsh"] } });
  });

  it("refuses a blank name and does nothing for the same name", () => {
    expect(renameOutcome(c("a", "Ramesh"), "  ")).toEqual({ kind: "empty" });
    expect(renameOutcome(c("a", "Ramesh"), "Ramesh")).toEqual({ kind: "same" });
  });

  it("does not repeat an alias already there", () => {
    const out = renameOutcome(c("a", "Ramsh", { aliases: ["Ramsh"] }), "Ramesh");
    expect(out.kind === "renamed" && out.customer.aliases).toEqual(["Ramsh"]);
  });
});

describe("K17 §2.1 phone and consent", () => {
  const rec: CustomerRecord = {
    id: "a", shopId: "shop-1", name: "Ramesh", phone: null, consent: null, deletedAt: null,
    source: "typed", aliases: [], contactRef: null, whatsappOptIn: null,
  };

  it("saving a phone without the tick is blocked, in savePhone itself", () => {
    expect(() => savePhone(owner, [rec], "a", "9876543210", null)).toThrow();
    expect(() => savePhone(owner, [rec], "a", "9876543210", { given: false, at: "2026-12-13T10:00:00+05:30" })).toThrow();
  });

  it("the UI helper blocks a save without the tick and stores nothing", () => {
    expect(savePhoneOutcome(owner, [], c("a", "Ramesh"), "9876543210", false, "2026-12-13T10:00:00+05:30"))
      .toEqual({ kind: "blocked", reason: "consent_required" });
  });

  it("a bad number is refused", () => {
    expect(savePhoneOutcome(owner, [], c("a", "Ramesh"), "12345", true, "2026-12-13T10:00:00+05:30"))
      .toEqual({ kind: "blocked", reason: "bad_phone" });
  });

  it("with the tick, saves the number on the K16 record with the last four digits and the consent time", () => {
    const out = savePhoneOutcome(owner, [], c("a", "Ramesh"), "98765 43210", true, "2026-12-13T10:00:00+05:30");
    expect(out).toMatchObject({ kind: "saved", phoneLast4: "3210" });
    expect(out.kind === "saved" && out.records[0]).toMatchObject({ id: "a", phone: "+919876543210", consent: { at: "2026-12-13T10:00:00+05:30" } });
  });

  it("a phone set through the K17 path is readable from the K16 record, and a K16 phone is readable by the K17 path", () => {
    const out = savePhoneOutcome(owner, [], c("a", "Ramesh"), "9876543210", true, "2026-12-13T10:00:00+05:30");
    const records = out.kind === "saved" ? out.records : [];
    expect(records.find((r) => r.id === "a")?.phone).toBe("+919876543210");
    expect(phoneOf(records, "a")).toEqual({ phone: "+919876543210", last4: "3210" });
    // K16 side writes (savePhone directly), K17 side reads.
    const viaK16 = savePhone(owner, [rec], "a", "9123456780", { given: true, at: "2026-12-13T10:00:00+05:30" });
    expect(phoneOf(viaK16, "a")?.last4).toBe("6780");
    // K17 side removes, K16 record shows it cleared with consent.
    expect(removePhoneFromRecords(viaK16, "a")[0]).toMatchObject({ phone: null, consent: null, whatsappOptIn: null });
  });

  it("rename updates the same K16 record's name and aliases", () => {
    const renamed = renameOutcome(c("a", "Ramsh"), "Ramesh");
    const records = renamed.kind === "renamed" ? upsertRecord([{ ...rec, name: "Ramsh" }], "shop-1", renamed.customer) : [];
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ id: "a", name: "Ramesh", aliases: ["Ramsh"] });
  });
});
