// K14 §2. Item-table import (CSV or JSON): parse, validate and preview. Pure: no DOM.
// Tax and HSN from the file are kept only for regular (GST-registered) shops, and only after the shopkeeper confirms (L5).
// Unregistered and composition shops never see tax fields, so their tax and HSN columns are ignored.
import type { Item, TaxStatus } from "../engine/types";
import { parseRupeesToPaise, parseTaxPercent } from "./state";

export const IMPORT_UNITS = ["kg", "g", "l", "ml", "pc", "dozen", "packet", "quintal"] as const;
export type ImportProblem = "name" | "unit" | "mrp" | "tax" | "hsn";

export interface ImportRow {
  line: number;
  name: string;
  unit: string;
  mrpPaise: number | null;
  taxRatePercent: number | null;  // only ever set for regular shops
  hsn: string | null;             // only ever set for regular shops
  problems: ImportProblem[];      // a row with any problem is not imported
}

export interface ImportPreview {
  rows: ImportRow[];
  ready: number;
  flagged: number;
}

interface Cells { name: string; unit: string; mrp: string; tax: string; hsn: string }

const HSN_FORMAT = /^\d{4,8}$/;
const HEADER = /^(name|item|saman|product)$/i;

function cell(v: unknown): string {
  return v === null || v === undefined ? "" : String(v).trim();
}

function rowFrom(line: number, c: Cells, regular: boolean): ImportRow {
  const problems: ImportProblem[] = [];
  if (c.name === "" || c.name.length > 60) problems.push("name");
  const unit = c.unit.toLowerCase() || "pc";
  if (!(IMPORT_UNITS as readonly string[]).includes(unit)) problems.push("unit");
  let mrpPaise: number | null = null;
  if (c.mrp !== "") {
    const p = parseRupeesToPaise(c.mrp);
    if (p === null) problems.push("mrp"); else mrpPaise = p;
  }
  let taxRatePercent: number | null = null;
  let hsn: string | null = null;
  if (regular) {
    const tax = parseTaxPercent(c.tax);
    if (tax === undefined) problems.push("tax"); else taxRatePercent = tax;
    if (c.hsn !== "") {
      if (HSN_FORMAT.test(c.hsn)) hsn = c.hsn; else problems.push("hsn");
    }
  }
  return { line, name: c.name, unit, mrpPaise, taxRatePercent, hsn, problems };
}

/** Parses and validates an uploaded CSV or JSON file. Nothing is saved here. */
export function parseImportFile(raw: string, taxStatus: TaxStatus): ImportPreview {
  const regular = taxStatus === "regular";
  const text = raw.trim();
  const cells: { line: number; c: Cells }[] = [];
  if (text.startsWith("[")) {
    let arr: unknown = null;
    try { arr = JSON.parse(text); } catch { arr = null; }
    if (!Array.isArray(arr)) return { rows: [], ready: 0, flagged: 0 };
    arr.forEach((o, i) => {
      const r = (o ?? {}) as Record<string, unknown>;
      cells.push({
        line: i + 1,
        c: { name: cell(r.name ?? r.item), unit: cell(r.unit), mrp: cell(r.mrp ?? r.price), tax: cell(r.tax ?? r.gst), hsn: cell(r.hsn) },
      });
    });
  } else {
    text.split(/\r?\n/).forEach((l, i) => {
      const cols = l.split(",").map((x) => x.trim().replace(/^"|"$/g, ""));
      if (i === 0 && HEADER.test(cols[0] ?? "")) return;
      if (!cols.some((x) => x !== "")) return;
      cells.push({ line: i + 1, c: { name: cols[0] ?? "", unit: cols[1] ?? "", mrp: cols[2] ?? "", tax: cols[3] ?? "", hsn: cols[4] ?? "" } });
    });
  }
  const rows = cells.map(({ line, c }) => rowFrom(line, c, regular));
  const ready = rows.filter((r) => r.problems.length === 0).length;
  return { rows, ready, flagged: rows.length - ready };
}

/**
 * Items to add to the item table. Tax and HSN from the file are kept only when the shopkeeper confirmed them
 * and the shop is regular (L5). Otherwise they are null: "tax not set" until the shopkeeper fills them in.
 */
export function itemsFromImport(rows: ImportRow[], taxStatus: TaxStatus, confirmTax: boolean): Item[] {
  const keepTax = taxStatus === "regular" && confirmTax;
  return rows
    .filter((r) => r.problems.length === 0)
    .map((r) => ({
      name: r.name,
      aliases: [],
      unit: r.unit,
      taxRatePercent: keepTax ? r.taxRatePercent : null,
      defaultPaise: r.mrpPaise,
      hsn: keepTax ? r.hsn : null,
    }));
}
