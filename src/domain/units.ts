// K02 §3. Units and conversion to the base unit (grams, millilitres or pieces).
// Quantities of different base units are never added together.

export type BaseUnit = "g" | "ml" | "pc";

interface UnitDef { base: BaseUnit; factor: number; canonical: string }

const UNITS = new Map<string, UnitDef>([
  ["kg", { base: "g", factor: 1000, canonical: "kg" }],
  ["kilo", { base: "g", factor: 1000, canonical: "kg" }],
  ["kilogram", { base: "g", factor: 1000, canonical: "kg" }],
  ["किलो", { base: "g", factor: 1000, canonical: "kg" }],
  ["g", { base: "g", factor: 1, canonical: "g" }],
  ["gram", { base: "g", factor: 1, canonical: "g" }],
  ["gm", { base: "g", factor: 1, canonical: "g" }],
  ["ग्राम", { base: "g", factor: 1, canonical: "g" }],
  ["quintal", { base: "g", factor: 100000, canonical: "quintal" }],
  ["क्विंटल", { base: "g", factor: 100000, canonical: "quintal" }],
  ["l", { base: "ml", factor: 1000, canonical: "l" }],
  ["ltr", { base: "ml", factor: 1000, canonical: "l" }],
  ["litre", { base: "ml", factor: 1000, canonical: "l" }],
  ["liter", { base: "ml", factor: 1000, canonical: "l" }],
  ["लीटर", { base: "ml", factor: 1000, canonical: "l" }],
  ["ml", { base: "ml", factor: 1, canonical: "ml" }],
  ["packet", { base: "pc", factor: 1, canonical: "packet" }],
  ["pack", { base: "pc", factor: 1, canonical: "packet" }],
  ["पैकेट", { base: "pc", factor: 1, canonical: "packet" }],
  ["pc", { base: "pc", factor: 1, canonical: "pc" }],
  ["pcs", { base: "pc", factor: 1, canonical: "pc" }],
  ["piece", { base: "pc", factor: 1, canonical: "pc" }],
  ["nag", { base: "pc", factor: 1, canonical: "pc" }],
  ["नग", { base: "pc", factor: 1, canonical: "pc" }],
  ["पीस", { base: "pc", factor: 1, canonical: "pc" }],
  ["dozen", { base: "pc", factor: 12, canonical: "dozen" }],
  ["darjan", { base: "pc", factor: 12, canonical: "dozen" }],
  ["दर्जन", { base: "pc", factor: 12, canonical: "dozen" }],
]);

/** Fractions spoken before a unit: "aadha kilo" = 0.5 kg, "paav" = 0.25 kg. */
export const QUANTITY_WORDS = new Map<string, number>([
  ["aadha", 0.5], ["आधा", 0.5], ["paav", 0.25], ["पाव", 0.25],
]);

export function unitInfo(unit: string): { base: BaseUnit; canonical: string } | null {
  const def = UNITS.get(unit.normalize("NFC").toLowerCase());
  return def ? { base: def.base, canonical: def.canonical } : null;
}

/** Quantity in the unit the shopkeeper said → integer quantity in the base unit. Null if not representable. */
export function toBase(qty: number, unit: string): { base: BaseUnit; qtyBase: number } | null {
  const def = UNITS.get(unit.normalize("NFC").toLowerCase());
  if (!def || !Number.isFinite(qty) || qty < 0) return null;
  const raw = qty * def.factor;
  const qtyBase = Math.round(raw);
  if (Math.abs(raw - qtyBase) > 1e-9 || !Number.isSafeInteger(qtyBase) || qtyBase < 0) return null;
  return { base: def.base, qtyBase };
}

/** Base units in one sold unit: 1000 for kg, 12 for dozen, 1 for pc. Null if the unit is unknown. */
export function perUnitBase(unit: string): number | null {
  const def = UNITS.get(unit.normalize("NFC").toLowerCase());
  return def ? def.factor : null;
}
