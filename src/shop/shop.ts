// K10 §2 (setup), K11 §1 (erasure). Shop profile, item table and customers. Each write is checked against the
// actor's role and shop before it changes anything. Pure: returns new values, ids come in.
import { unitInfo } from "../domain/units";
import type { Item, TaxStatus } from "../engine/types";
import { authorize } from "../auth/roles";
import type { Actor } from "../auth/writes";
import { AuthError } from "../auth/types";
import type { ConsentRecord } from "../consent/consent";

export interface ShopProfile {
  id: string;
  name: string | null;
  town: string | null;
  taxStatus: TaxStatus | null;   // null until the owner answers (required step)
  gstin: string | null;          // only for registered shops
  stateName: string | null;      // only for registered shops
  prefix: string;                // default "KB" (K10 §2 step 5)
  upiId: string | null;
}

export type CustomerSource = "typed" | "voice" | "contact_pick" | "csv";

export interface CustomerRecord {
  id: string;
  shopId: string;
  name: string;
  phone: string | null;
  consent: ConsentRecord | null;
  deletedAt: string | null;
  source: CustomerSource;
  aliases: string[];                    // spoken variants, e.g. "Sharma" for "Sharma ji" (K16 §5)
  contactRef: string | null;            // opaque id from the phone picker; device-local, never synced (K16 §2)
  whatsappOptIn: ConsentRecord | null;  // K15 §4; off by default
}

/** K16 §2: a record saved before K16 has no source, aliases or contact link. Fills those in; nothing else changes. */
export function migrateCustomer(
  c: Omit<CustomerRecord, "source" | "aliases" | "contactRef" | "whatsappOptIn"> & Partial<Pick<CustomerRecord, "source" | "aliases" | "contactRef" | "whatsappOptIn">>,
): CustomerRecord {
  return {
    ...c,
    source: c.source ?? "typed",
    aliases: c.aliases ?? [],
    contactRef: c.contactRef ?? null,
    whatsappOptIn: c.whatsappOptIn ?? null,
  };
}

const PREFIX_RE = /^[A-Z][A-Z0-9]*$/;
// 15 characters: 2-digit state code, PAN (5 letters, 4 digits, 1 letter), entity code, 'Z', check character.
// K10 §2 step 4: the format is checked here, not verified against the government portal.
const GSTIN_RE = /^(\d{2})[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function newProfile(id: string): ShopProfile {
  return { id, name: null, town: null, taxStatus: null, gstin: null, stateName: null, prefix: "KB", upiId: null };
}

/** Format check only: 15 characters, state code 01–38. Returns an error message or null. */
export function gstinProblem(gstin: string): string | null {
  const m = GSTIN_RE.exec(gstin);
  if (!m) return "GSTIN ka format galat hai (15 akshar)";
  const code = Number(m[1]);
  if (code < 1 || code > 38) return "GSTIN ka state code galat hai";
  return null;
}

function assertShop(actor: Actor, profile: ShopProfile): void {
  if (profile.id !== actor.shopId) throw new AuthError("record belongs to another shop", "wrong_shop");
}

/** Shop name and town (K10 §2 step 2). The name is required; the town is optional. */
export function setShopDetails(
  actor: Actor, p: ShopProfile, d: { name: string; town?: string | null; prefix?: string; upiId?: string | null },
): ShopProfile {
  authorize(actor.role, "shop.setup");
  assertShop(actor, p);
  const name = d.name.trim();
  if (name === "") throw new AuthError("shop name is required", "invalid");
  const prefix = (d.prefix ?? p.prefix).trim().toUpperCase();
  if (!PREFIX_RE.test(prefix)) throw new AuthError("bill prefix must be letters and digits, starting with a letter", "invalid");
  const upi = d.upiId === undefined ? p.upiId : d.upiId?.trim() || null;
  return { ...p, name, town: d.town?.trim() || null, prefix, upiId: upi };
}

/**
 * Tax status (K10 §2 step 3). Owner only (K10 §1). Registered shops (regular or composition) must give a GSTIN
 * and a state; unregistered shops keep neither.
 */
export function setTaxStatus(
  actor: Actor, p: ShopProfile, status: TaxStatus, d: { gstin?: string | null; stateName?: string | null } = {},
): ShopProfile {
  authorize(actor.role, "shop.tax_status");
  assertShop(actor, p);
  if (status === "unregistered") return { ...p, taxStatus: status, gstin: null, stateName: null };
  const gstin = (d.gstin ?? "").trim().toUpperCase();
  const problem = gstinProblem(gstin);
  if (problem) throw new AuthError(problem, "invalid");
  const stateName = d.stateName?.trim() ?? "";
  if (stateName === "") throw new AuthError("state is required for a registered shop", "invalid");
  return { ...p, taxStatus: status, gstin, stateName };
}

/**
 * Adds an item (K10 §2 step 7). Owner only. Tax rate and HSN are allowed only for regular shops; for other shops
 * they must be left out, and the app says so instead of asking. A missing rate stays null ("tax not set", L5).
 */
export function addItem(
  actor: Actor, items: Item[], taxStatus: TaxStatus | null,
  d: { name: string; unit: string; pricePaise?: number | null; taxRatePercent?: number | null; hsn?: string | null },
): Item[] {
  authorize(actor.role, "item.write");
  const name = d.name.trim();
  if (name === "") throw new AuthError("item name is required", "invalid");
  if (items.some((i) => i.name.toLowerCase() === name.toLowerCase())) throw new AuthError(`item ${name} already exists`, "invalid");
  const info = unitInfo(d.unit);
  if (!info) throw new AuthError(`unknown unit ${d.unit}`, "invalid");
  if (d.pricePaise !== undefined && d.pricePaise !== null && (!Number.isSafeInteger(d.pricePaise) || d.pricePaise < 0)) {
    throw new AuthError("price must be whole paise, not negative", "invalid");
  }
  const regular = taxStatus === "regular";
  if (!regular && (d.taxRatePercent != null || d.hsn)) {
    throw new AuthError("tax rate and HSN are only for regular GST shops", "invalid");
  }
  if (d.taxRatePercent != null && (!Number.isFinite(d.taxRatePercent) || d.taxRatePercent < 0 || d.taxRatePercent > 100)) {
    throw new AuthError("tax rate must be between 0 and 100", "invalid");
  }
  const item: Item = {
    name, aliases: [], unit: info.canonical, taxRatePercent: regular ? d.taxRatePercent ?? null : null,
    defaultPaise: d.pricePaise ?? null, hsn: regular ? d.hsn?.trim() || null : null,
  };
  return [...items, item];
}

/** Adds a customer by name. Phone numbers come later, through consent (consent.ts). */
export function addCustomer(actor: Actor, customers: CustomerRecord[], id: string, name: string): CustomerRecord[] {
  authorize(actor.role, "customer.write");
  const n = name.trim();
  if (n === "") throw new AuthError("customer name is required", "invalid");
  const c: CustomerRecord = {
    id, shopId: actor.shopId, name: n, phone: null, consent: null, deletedAt: null,
    source: "typed", aliases: [], contactRef: null, whatsappOptIn: null,
  };
  return [...customers, c];
}

/**
 * Erases a customer's name and phone and clears consent, but keeps the record id, so the ledger totals still
 * point at it (K11 §1). Owner only.
 */
export function deleteCustomer(actor: Actor, customers: CustomerRecord[], id: string, atIso: string): CustomerRecord[] {
  authorize(actor.role, "customer.delete");
  const c = customers.find((x) => x.id === id);
  if (!c) throw new AuthError("customer not found", "invalid");
  if (c.shopId !== actor.shopId) throw new AuthError("record belongs to another shop", "wrong_shop");
  return customers.map((x) =>
    x.id === id
      ? { ...x, name: "(hata diya)", phone: null, consent: null, aliases: [], contactRef: null, whatsappOptIn: null, deletedAt: atIso }
      : x,
  );
}
