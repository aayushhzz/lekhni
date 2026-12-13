// K16 §3–§5. User-picked contact import: parse the list the user chose, preview it, save it with one batch
// consent, and undo the batch. Pure: no device access, no clock, no fetch. The caller reads the picker or file
// and passes the rows in; ids come in through newId.
import { normalizePhone } from "../auth/auth";
import { authorize } from "../auth/roles";
import type { Actor } from "../auth/writes";
import { AuthError } from "../auth/types";
import type { ConsentInput, ConsentRecord } from "../consent/consent";
import { matchCustomers, nameTokens } from "../engine/resolve";
import type { Customer } from "../engine/types";
import { deleteCustomer, type CustomerRecord } from "./shop";

export type ImportSource = "contact_pick" | "csv";
export interface ImportRow { name: string; rawPhone: string | null; contactRef?: string | null }
export type RowStatus = "new" | "already_in_khata" | "check_name" | "bad_number" | "duplicate";
export interface PreviewRow {
  name: string;
  phone: string | null;     // normalized "+91XXXXXXXXXX", or null for a name-only row
  status: RowStatus;
  reason: string | null;
  matchId: string | null;   // the existing customer this row points at
  aliases: string[];
  contactRef: string | null;
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

/** Turns the text the user pasted or uploaded into rows. Accepts vCard (.vcf) cards and "name, number" lines. */
export function parseContactText(text: string): ImportRow[] {
  if (/BEGIN:VCARD/i.test(text)) {
    return text.split(/BEGIN:VCARD/i).slice(1).map((card) => {
      const fn = /^FN(?:;[^:\n]*)?:(.*)$/im.exec(card)?.[1] ?? "";
      const tel = /^TEL(?:;[^:\n]*)?:(.*)$/im.exec(card)?.[1]?.trim() ?? "";
      return { name: clean(fn), rawPhone: tel === "" ? null : tel };
    });
  }
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== "" && !/^name\s*,\s*phone/i.test(l))
    .map((line) => {
      const cut = line.lastIndexOf(",");
      if (cut < 0) return { name: clean(line), rawPhone: null };
      const phone = line.slice(cut + 1).trim();
      return { name: clean(line.slice(0, cut)), rawPhone: phone === "" ? null : phone };
    });
}

/** Honorific-stripped form only ("Sharma ji" → "Sharma"). Nothing is transliterated or invented (K16 §5). */
function aliasesFor(name: string): string[] {
  const kept = name.split(" ").filter((w) => nameTokens(w).length > 0).join(" ");
  return kept !== "" && kept !== name ? [kept] : [];
}

/** The matching view of a live customer, for matchCustomers (engine type; phone digits are not needed here). */
const view = (c: CustomerRecord): Customer => ({ id: c.id, name: c.name, phoneLast4: null, lastVisit: null, aliases: c.aliases });

/**
 * Classifies every row before anything is saved (K16 §4 step 1–2). Order: bad number, duplicate in this list,
 * already in the khata, similar name or alias collision (check_name), else new. Never merges (C3).
 */
export function previewImport(rows: ImportRow[], existing: CustomerRecord[]): PreviewRow[] {
  const live = existing.filter((c) => c.deletedAt === null);
  const liveView = live.map(view);
  const seen = new Set<string>();
  return rows.map((r) => {
    const name = clean(r.name);
    const aliases = aliasesFor(name);
    const base = { name, aliases, contactRef: r.contactRef ?? null };
    if (name === "") return { ...base, phone: null, status: "bad_number", reason: "name is missing", matchId: null };

    let phone: string | null = null;
    if (r.rawPhone !== null) {
      phone = normalizePhone(r.rawPhone);
      if (!phone) {
        return { ...base, phone, status: "bad_number", reason: "not a 10-digit mobile starting 6–9 (landline, short or foreign numbers are not saved)", matchId: null };
      }
      if (seen.has(phone)) return { ...base, phone, status: "duplicate", reason: "same number earlier in this list", matchId: null };
      seen.add(phone);
      const same = live.find((c) => c.phone === phone);
      if (same) return { ...base, phone, status: "already_in_khata", reason: null, matchId: same.id };
    }

    const similar = matchCustomers(liveView, name);
    const aliasHit = aliases.some((a) => matchCustomers(liveView, a).length > 0);
    if (similar.length > 0 || aliasHit) {
      return { ...base, phone, status: "check_name", reason: "similar name in the khata; you decide", matchId: similar[0]?.id ?? null };
    }
    return { ...base, phone, status: "new", reason: null, matchId: null };
  });
}

export interface ImportResult { customers: CustomerRecord[]; addedIds: string[] }

/**
 * Saves the rows the user kept (K16 §4 steps 3 and 5). Only "new" and "check_name" rows (kept by the owner)
 * may be saved. One batch consent covers every phone in the batch: unticked, the rows are saved name only.
 * Creates no ledger entries and no money (L1–L3).
 */
export function importBatch(
  actor: Actor, customers: CustomerRecord[], picks: PreviewRow[], source: ImportSource,
  consent: ConsentInput | null, newId: () => string,
): ImportResult {
  authorize(actor.role, "customer.write");
  for (const p of picks) {
    if (p.status !== "new" && p.status !== "check_name") throw new AuthError(`row cannot be saved: ${p.status}`, "invalid");
  }
  const given = consent?.given === true;
  if (given && !Number.isFinite(Date.parse(consent.at))) throw new AuthError("consent time is not a valid date", "invalid");

  const addedIds: string[] = [];
  const added: CustomerRecord[] = picks.map((p) => {
    const id = newId();
    addedIds.push(id);
    const phone = given && p.phone ? p.phone : null;
    const recorded: ConsentRecord | null = phone && consent?.given === true ? { at: consent.at, recordedBy: actor.memberId } : null;
    return {
      id, shopId: actor.shopId, name: p.name, phone, consent: recorded, deletedAt: null,
      source, aliases: p.aliases, contactRef: source === "contact_pick" ? p.contactRef ?? null : null, whatsappOptIn: null,
    };
  });
  return { customers: [...customers, ...added], addedIds };
}

export interface UndoResult { customers: CustomerRecord[]; removedIds: string[]; skippedIds: string[] }

/**
 * Undoes a batch (K16 §4 step 5). Removes (erases, K11 §1) only customers with no ledger entries; a customer
 * with entries is skipped and reported. Owner only, like any erasure.
 */
export function undoImport(
  actor: Actor, customers: CustomerRecord[], batchIds: string[], hasEntries: (id: string) => boolean, atIso: string,
): UndoResult {
  authorize(actor.role, "customer.delete");
  let next = customers;
  const removedIds: string[] = [];
  const skippedIds: string[] = [];
  for (const id of batchIds) {
    if (hasEntries(id)) { skippedIds.push(id); continue; }
    const c = next.find((x) => x.id === id);
    if (!c || c.deletedAt) continue;
    next = deleteCustomer(actor, next, id, atIso);
    removedIds.push(id);
  }
  return { customers: next, removedIds, skippedIds };
}
