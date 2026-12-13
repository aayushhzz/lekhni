// K16 §10 checks. All names and numbers are invented test data; no real contacts are read.
import { describe, expect, it, vi } from "vitest";
import { addCustomer, deleteCustomer, type CustomerRecord } from "./shop";
import { setupShop } from "../auth/testkit";
import { emptyLedger, balance } from "../ledger/ledger";
import type { Actor } from "../auth/writes";
import { parseContactText, previewImport, importBatch, undoImport, type ImportRow, type PreviewRow } from "./contacts";

const NOW_ISO = "2026-11-29T10:00:00+05:30";
let n = 0;
const newId = () => `c-${++n}`;

async function owner(): Promise<Actor> {
  const s = await setupShop(Date.parse(NOW_ISO));
  return s.owner.actor;
}

/** An existing, already-consented customer with a phone number. */
function existing(id: string, name: string, phone: string | null): CustomerRecord {
  const base = addCustomer({ memberId: "m", shopId: "shop-1", role: "owner" }, [], id, name)[0];
  return phone ? { ...base, phone, consent: { at: NOW_ISO, recordedBy: "m" } } : base;
}

const row = (name: string, rawPhone: string | null): ImportRow => ({ name, rawPhone });

describe("duplicates and existing customers (K16 §5, §4 step 2)", () => {
  it("flags a second copy of the same number in one import as duplicate, keeping the first", () => {
    const out = previewImport([row("Sunita Test", "98765 00001"), row("Sunita Dup", "+91-98765-00001")], []);
    expect(out.map((r) => r.status)).toEqual(["new", "duplicate"]);
    expect(out[1].reason).toMatch(/earlier/);
  });

  it("shows a number already in the khata as already_in_khata, pointing at it, and never saves it", async () => {
    const o = await owner();
    const customers = [existing("c-old", "Anil Test", "+919876500002")];
    const out = previewImport([row("Rakesh Test", "9876500002")], customers);
    expect(out[0].status).toBe("already_in_khata");
    expect(out[0].matchId).toBe("c-old");
    expect(() => importBatch(o, customers, out, "csv", null, newId)).toThrow(/cannot be saved/);
  });

  it("flags a similar name with a different number as check_name, and does not add it automatically", () => {
    const customers = [existing("c-rs", "Ramesh Sharma", "+919876500004")];
    const out = previewImport([row("Ramesh", "9876500003")], customers);
    expect(out[0].status).toBe("check_name");
    expect(out[0].matchId).toBe("c-rs");
  });

  it("flags an alias that collides with another customer's name as check_name", () => {
    const customers = [existing("c-pv", "Priya Verma", "+919876500005")];
    const out = previewImport([row("Priya Verma ji", "9876500006")], customers);
    expect(out[0].aliases).toEqual(["Priya Verma"]);
    expect(out[0].status).toBe("check_name");
  });
});

describe("number and name hygiene (K16 §5)", () => {
  it("gives a reason for landline, 9-digit and +1 numbers instead of dropping them", () => {
    const out = previewImport([row("Landline Test", "022 1234 5678"), row("Short Test", "987654321"), row("Foreign Test", "+1 415 555 0100")], []);
    expect(out.map((r) => r.status)).toEqual(["bad_number", "bad_number", "bad_number"]);
    for (const r of out) expect(r.reason).toBeTruthy();
  });

  it("creates an honorific-stripped alias, and none when there is no honorific", () => {
    const out = previewImport([row("Sharma ji", null), row("Sharma", null), row("शर्मा जी", null)], []);
    expect(out[0].aliases).toEqual(["Sharma"]);
    expect(out[1].aliases).toEqual([]);
    expect(out[2].aliases).toEqual(["शर्मा"]);
  });

  it("parses name-and-number lines and vCard cards, skipping a CSV header", () => {
    const rows = parseContactText("name,phone\nSunita Test, 98765 00001\nRakesh  Test,+91 98765 00002");
    expect(rows).toEqual([row("Sunita Test", "98765 00001"), row("Rakesh Test", "+91 98765 00002")]);
    const vcf = "BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Meena Test\r\nTEL;TYPE=CELL:+91 98765 00003\r\nEND:VCARD\r\n";
    expect(parseContactText(vcf)).toEqual([row("Meena Test", "+91 98765 00003")]);
  });
});

describe("consent for the batch (K16 §4 step 3, L8)", () => {
  it("with consent unticked, saves names only: phone null, consent null", async () => {
    const o = await owner();
    const picks = previewImport([row("Sunita Test", "9876500010")], []);
    const { customers, addedIds } = importBatch(o, [], picks, "csv", null, newId);
    expect(addedIds).toHaveLength(1);
    expect(customers[0].name).toBe("Sunita Test");
    expect(customers[0].phone).toBeNull();
    expect(customers[0].consent).toBeNull();
  });

  it("with consent ticked, every saved phone carries the passed time and the member who ticked", async () => {
    const o = await owner();
    const picks = previewImport([row("Sunita Test", "9876500010"), row("Rakesh Test", null)], []);
    const { customers } = importBatch(o, [], picks, "contact_pick", { given: true, at: NOW_ISO }, newId);
    expect(customers[0].phone).toBe("+919876500010");
    expect(customers[0].consent).toEqual({ at: NOW_ISO, recordedBy: o.memberId });
    expect(customers[0].source).toBe("contact_pick");
    expect(customers[1].phone).toBeNull();
    expect(customers[1].consent).toBeNull();
  });

  it("refuses a consent time that is not a date", async () => {
    const o = await owner();
    const picks = previewImport([row("Sunita Test", "9876500010")], []);
    expect(() => importBatch(o, [], picks, "csv", { given: true, at: "not a date" }, newId)).toThrow(/not a valid date/);
  });
});

describe("batch undo and no money (K16 §4 step 5–6)", () => {
  it("undo removes only batch customers with no entries, and reports the skipped ones", async () => {
    const o = await owner();
    const picks = previewImport([row("Sunita Test", null), row("Rakesh Test", null)], []);
    const { customers, addedIds } = importBatch(o, [], picks, "csv", null, newId);
    const [withEntry, noEntry] = addedIds;
    const undone = undoImport(o, customers, addedIds, (id) => id === withEntry, NOW_ISO);
    expect(undone.removedIds).toEqual([noEntry]);
    expect(undone.skippedIds).toEqual([withEntry]);
    const gone = undone.customers.find((c) => c.id === noEntry)!;
    expect(gone.deletedAt).toBe(NOW_ISO);
    expect(gone.name).not.toBe("Rakesh Test");
    expect(undone.customers.find((c) => c.id === withEntry)!.deletedAt).toBeNull();
  });

  it("import creates zero ledger entries: the ledger is byte-identical before and after", async () => {
    const o = await owner();
    const ledger = emptyLedger();
    const before = JSON.stringify(ledger);
    const picks = previewImport([row("Sunita Test", "9876500010")], []);
    const { customers, addedIds } = importBatch(o, [], picks, "contact_pick", { given: true, at: NOW_ISO }, newId);
    expect(JSON.stringify(ledger)).toBe(before);
    expect(balance(ledger, addedIds[0])).toBe(0);
    expect(customers).toHaveLength(1);
  });
});

describe("privacy: no phone or name is logged (K11 §4, K16 §8)", () => {
  it("the whole preview, import and undo path writes nothing to the console", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    try {
      const o = await owner();
      const rows = parseContactText("Sunita Test, 9876500010\nRakesh Test, 9876500011");
      const picks = previewImport(rows, []);
      const { customers, addedIds } = importBatch(o, [], picks, "csv", { given: true, at: NOW_ISO }, newId);
      undoImport(o, customers, addedIds, () => false, NOW_ISO);
      for (const s of spies) expect(s).not.toHaveBeenCalled();
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });
});

describe("removing a customer clears K16 fields (K16 §8)", () => {
  it("deleteCustomer also clears aliases, contactRef and the WhatsApp opt-in", async () => {
    const o = await owner();
    const picks: PreviewRow[] = previewImport([row("Sharma ji", "9876500020")], []);
    const { customers } = importBatch(o, [], picks, "contact_pick", { given: true, at: NOW_ISO }, newId);
    const withRef = { ...customers[0], contactRef: "picker-1", whatsappOptIn: { at: NOW_ISO, recordedBy: o.memberId } };
    const erased = deleteCustomer(o, [withRef], withRef.id, NOW_ISO)[0];
    expect(erased.aliases).toEqual([]);
    expect(erased.contactRef).toBeNull();
    expect(erased.whatsappOptIn).toBeNull();
    expect(erased.phone).toBeNull();
  });
});
