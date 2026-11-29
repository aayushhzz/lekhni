// Pilot kit (K12 §1, §3, §4, §7). Pure functions: the clock and the files are passed in, and nothing touches the network.
// Money is integer paise. Shops are opaque codes (S01 ...). No record or export holds a name, phone number or email.

export const PILOT_SHOP_COUNT = 10;
export const MEASURE_WEEK = 4; // K12 §3 targets are "by week 4"

// K12 §3 targets.
export const TARGETS = {
  dailyUserShops: 7, // shops with at least 5 entries on 5 of 7 days
  entriesPerDay: 5,
  daysPerWeek: 5,
  medianVoiceSecBelow: 15,
  medianTypingSecBelow: 30,
  parserPassPctAtLeast: 90,
  reversalPctBelow: 2,
  activeShops: 8,
  willingShops: 6,
  payingShops: 3,
};

// K12 §7 gives the Go rule only. The Stop band is a PROPOSAL: the founder confirms or changes it before week 4 ends.
export const EXIT_RULES = {
  go: { dailyUserShops: TARGETS.dailyUserShops, unexplainedPaise: 0, payingShops: TARGETS.payingShops },
  stopProposal: { dailyUserShopsAtMost: 3, payingShopsAtMost: 1 },
};

export const EXPORT_FORMAT = "lekhni-pilot-export";
export const SHOP_CODE = /^S\d{2}$/;
const ENTRY_KINDS = ["credit_sale", "cash_sale", "payment", "reversal", "opening_balance"];
const SALE_KINDS = ["credit_sale", "cash_sale", "payment"];
const SOURCES = ["voice", "text", "tap", "import"];
const ENTRY_KEYS = ["id", "customerId", "kind", "amountPaise", "createdAt", "source", "reversesEntryId", "confirmedByUser"];
export const AREAS = ["setup", "sale_entry", "voice", "reversal", "khata_balance", "bill", "sync", "login", "other"];
export const CAUSES = [
  "entry_missing_in_app",
  "entry_missing_in_paper",
  "wrong_amount",
  "wrong_customer",
  "reversal_not_in_paper",
  "timing_cutoff",
  "paper_error",
  "unknown", // "unknown" never counts as explained
];
export const CHOICES = ["pay99", "pay199", "free50"];
export const REASONS = ["fair", "too_expensive", "need_more_entries", "not_daily", "other"];

const FIELDS = {
  support: ["type", "at", "shopCode", "week", "area", "question"],
  sale_test: ["type", "at", "shopCode", "week", "mode", "seconds", "parserCorrect", "readbackChanged", "phrase"],
  price: ["type", "at", "shopCode", "week", "choice", "paid", "reason", "note"],
  mismatch: ["type", "at", "shopCode", "week", "id", "paperPaise", "appPaise", "note"],
  mismatch_resolution: ["type", "at", "shopCode", "week", "resolves", "cause", "note"],
};

const IST_OFFSET_MS = 19_800_000;
const DAY_MS = 86_400_000;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isIso = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}T/.test(s) && !Number.isNaN(Date.parse(s));
const isDay = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
export const isWeek = (w) => Number.isInteger(w) && w >= 1 && w <= 4;
const isPaise = (v) => Number.isSafeInteger(v) && v >= 0;

function onlyKeys(obj, allowed, where, problems) {
  for (const k of Object.keys(obj)) {
    if (!allowed.includes(k)) problems.push(`${where}: field "${k}" is not allowed (no personal fields in pilot data)`);
  }
}

// Free text is scanned for phone numbers and email addresses. Names cannot be detected; the founder uses sample names.
const PHONE = /(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}|\d{10,}/;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
export function piiFindings(text) {
  if (typeof text !== "string") return [];
  const out = [];
  if (PHONE.test(text)) out.push("looks like a phone number");
  if (EMAIL.test(text)) out.push("looks like an email address");
  return out;
}

/** "1234.5" -> 123450. Returns null for anything else. No floats are used. */
export function rupeesToPaise(text) {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(String(text ?? "").trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0")) : null;
}

export function formatRupees(paise) {
  const abs = Math.abs(paise);
  return `${paise < 0 ? "-" : ""}₹${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

/** Calendar day in India (IST, UTC+5:30), as YYYY-MM-DD. Shop days follow local time. */
export function istDate(iso) {
  return new Date(Date.parse(iso) + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Day 0 is the pilot start day. */
export function dayIndex(pilotStart, iso) {
  return Math.round((Date.parse(istDate(iso)) - Date.parse(pilotStart)) / DAY_MS);
}

/** Week n covers day indexes 7(n-1) to 7n-1. */
export function weekDays(n) {
  return { from: 7 * (n - 1), to: 7 * n - 1 };
}

export function median(xs) {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Checks a ledger export file (the pilot export format, see docs/pilot-kit.md). */
export function validateExport(doc) {
  const p = [];
  if (!isObj(doc)) return ["export is not an object"];
  if (doc.format !== EXPORT_FORMAT || doc.version !== 1) p.push(`format must be "${EXPORT_FORMAT}" version 1`);
  if (!isDay(doc.pilotStart)) p.push("pilotStart must be a date, YYYY-MM-DD");
  if (!Array.isArray(doc.shops)) return [...p, "shops must be a list"];
  const codes = new Set();
  doc.shops.forEach((shop, i) => {
    const where = `shops[${i}]`;
    if (!isObj(shop)) return p.push(`${where} is not an object`);
    onlyKeys(shop, ["shopCode", "entries"], where, p);
    if (!SHOP_CODE.test(shop.shopCode ?? "")) p.push(`${where}.shopCode must look like S01 (opaque code, never a name)`);
    if (codes.has(shop.shopCode)) p.push(`${where}.shopCode ${shop.shopCode} is duplicated`);
    codes.add(shop.shopCode);
    if (!Array.isArray(shop.entries)) return p.push(`${where}.entries must be a list`);
    const ids = new Set();
    shop.entries.forEach((e, j) => {
      const w = `${where}.entries[${j}]`;
      if (!isObj(e)) return p.push(`${w} is not an object`);
      onlyKeys(e, ENTRY_KEYS, w, p);
      if (typeof e.id !== "string" || e.id === "") p.push(`${w}.id is missing`);
      else if (ids.has(e.id)) p.push(`${w}.id ${e.id} is duplicated`);
      ids.add(e.id);
      if (!ENTRY_KINDS.includes(e.kind)) p.push(`${w}.kind "${e.kind}" is unknown`);
      if (!Number.isSafeInteger(e.amountPaise)) p.push(`${w}.amountPaise must be an integer number of paise`);
      if (!isIso(e.createdAt)) p.push(`${w}.createdAt must be an ISO time`);
      if (e.source !== undefined && !SOURCES.includes(e.source)) p.push(`${w}.source "${e.source}" is unknown`);
      if (e.customerId !== undefined && e.customerId !== null && typeof e.customerId !== "string") p.push(`${w}.customerId must be an opaque id or null`);
      if (e.confirmedByUser !== true) p.push(`${w} is not confirmed by the user (I6)`);
      if (e.kind === "reversal" && typeof e.reversesEntryId !== "string") p.push(`${w} is a reversal with no reversesEntryId (I4)`);
    });
  });
  return p;
}

/** Checks one pilot log record (support, sale test, price test, mismatch, mismatch resolution). */
export function validateRecord(rec) {
  if (!isObj(rec)) return ["record is not an object"];
  const allowed = FIELDS[rec.type];
  if (!allowed) return [`unknown record type "${rec.type}"`];
  const p = [];
  onlyKeys(rec, allowed, rec.type, p);
  if (!isIso(rec.at)) p.push(`${rec.type}: at must be an ISO time`);
  if (!SHOP_CODE.test(rec.shopCode ?? "")) p.push(`${rec.type}: shopCode must look like S01 (opaque code, never a name)`);
  if (!isWeek(rec.week)) p.push(`${rec.type}: week must be 1 to 4`);
  const text = (field, max) => {
    if (rec[field] === undefined) return;
    if (typeof rec[field] !== "string" || rec[field].length > max) return p.push(`${rec.type}: ${field} must be text up to ${max} characters`);
    for (const f of piiFindings(rec[field])) p.push(`${rec.type}: ${field} ${f}; use a sample name and no numbers`);
  };
  switch (rec.type) {
    case "support":
      if (!AREAS.includes(rec.area)) p.push(`support: area "${rec.area}" is unknown`);
      if (typeof rec.question !== "string" || rec.question.trim() === "") p.push("support: question is required");
      text("question", 300);
      break;
    case "sale_test":
      if (!["voice", "typing"].includes(rec.mode)) p.push(`sale_test: mode must be voice or typing`);
      if (!(Number.isFinite(rec.seconds) && rec.seconds > 0 && rec.seconds <= 600)) p.push("sale_test: seconds must be a number above 0 and up to 600");
      if (typeof rec.parserCorrect !== "boolean") p.push("sale_test: parserCorrect must be yes or no");
      if (typeof rec.readbackChanged !== "boolean") p.push("sale_test: readbackChanged must be yes or no");
      text("phrase", 200);
      break;
    case "price":
      if (rec.week !== 3 && rec.week !== 4) p.push("price: the price test runs in week 3 or 4 (K12 §4)");
      if (!CHOICES.includes(rec.choice)) p.push(`price: choice must be one of ${CHOICES.join(", ")}`);
      if (typeof rec.paid !== "boolean") p.push("price: paid must be yes or no");
      if (rec.choice === "free50" && rec.paid === true) p.push("price: a shop on the free plan cannot have paid");
      if (!REASONS.includes(rec.reason)) p.push(`price: reason must be one of ${REASONS.join(", ")}`);
      text("note", 200);
      break;
    case "mismatch":
      if (!/^mm-\d{3,}$/.test(rec.id ?? "")) p.push("mismatch: id must look like mm-001");
      if (!isPaise(rec.paperPaise)) p.push("mismatch: paperPaise must be a whole number of paise");
      if (!isPaise(rec.appPaise)) p.push("mismatch: appPaise must be a whole number of paise");
      text("note", 200);
      break;
    case "mismatch_resolution":
      if (!/^mm-\d{3,}$/.test(rec.resolves ?? "")) p.push("mismatch_resolution: resolves must be a mismatch id like mm-001");
      if (!CAUSES.includes(rec.cause)) p.push(`mismatch_resolution: cause must be one of ${CAUSES.join(", ")}`);
      text("note", 200);
      break;
  }
  return p;
}

/** Checks a whole log: every record, plus cross-record rules (unique ids, resolutions point at earlier mismatches, one price test per shop). */
export function checkLog(records) {
  const problems = [];
  const priceShops = new Set();
  const ids = new Set();
  records.forEach((rec, i) => {
    const where = `record ${i + 1}`;
    for (const p of validateRecord(rec)) problems.push(`${where}: ${p}`);
    if (rec?.type === "mismatch") {
      if (ids.has(rec.id)) problems.push(`${where}: ${rec.id} is duplicated`);
      ids.add(rec.id);
    }
    if (rec?.type === "mismatch_resolution") {
      const orig = records.slice(0, i).find((r) => r?.type === "mismatch" && r.id === rec.resolves);
      if (!orig) problems.push(`${where}: resolves ${rec.resolves}, which is not an earlier mismatch`);
      else if (orig.shopCode !== rec.shopCode) problems.push(`${where}: shop differs from ${rec.resolves}`);
      else if (rec.week < orig.week) problems.push(`${where}: resolution is in an earlier week than ${rec.resolves}`);
    }
    if (rec?.type === "price") {
      if (priceShops.has(rec.shopCode)) problems.push(`${where}: price test already recorded for ${rec.shopCode}`);
      priceShops.add(rec.shopCode);
    }
  });
  return problems;
}

/** Price-test checker (K12 §4): a list of price records, one per shop. */
export function checkPriceRecords(records) {
  const problems = records.flatMap((r, i) => {
    const where = `record ${i + 1}`;
    if (r?.type !== "price") return [`${where}: type must be "price"`];
    return validateRecord(r).map((p) => `${where}: ${p}`);
  });
  const dupes = checkLog(records.filter((r) => r?.type === "price")).filter((p) => p.includes("already recorded"));
  const choice = (c) => records.filter((r) => r?.choice === c).length;
  return {
    problems: [...problems, ...dupes],
    summary: {
      shops: records.length,
      willing: records.filter((r) => r?.choice && r.choice !== "free50").length, // said yes to ₹99 or ₹199
      paying: records.filter((r) => r?.paid === true).length,
      byChoice: { pay99: choice("pay99"), pay199: choice("pay199"), free50: choice("free50") },
    },
  };
}

/** Mismatch state at the end of `through` (K12 §1). A mismatch is explained when its latest resolution has a known cause. */
export function mismatchState(records, through = MEASURE_WEEK) {
  const within = records.filter((r) => r.week <= through);
  const resolutions = within.filter((r) => r.type === "mismatch_resolution");
  const mismatches = within.filter((r) => r.type === "mismatch");
  const open = mismatches.filter((m) => {
    const latest = resolutions.filter((r) => r.resolves === m.id).at(-1);
    return !latest || latest.cause === "unknown";
  });
  return {
    count: mismatches.length,
    unexplainedCount: open.length,
    unexplainedPaise: open.reduce((sum, m) => sum + Math.abs(m.paperPaise - m.appPaise), 0),
  };
}

/** The weekly measures (K12 §3), per shop and in total. Targets are judged only at week 4; other weeks show TRACK. */
export function computeMeasures({ exportDoc, records, week = MEASURE_WEEK }) {
  const { pilotStart } = exportDoc;
  const { from, to } = weekDays(week);

  const shops = exportDoc.shops.map((shop) => {
    const items = shop.entries.map((e) => ({ kind: e.kind, day: dayIndex(pilotStart, e.createdAt) }));
    const perDay = new Map();
    for (const e of items) {
      if (SALE_KINDS.includes(e.kind) && e.day >= from && e.day <= to) perDay.set(e.day, (perDay.get(e.day) ?? 0) + 1);
    }
    const daysHit = [...perDay.values()].filter((c) => c >= TARGETS.entriesPerDay).length;
    const weekEntries = [...perDay.values()].reduce((a, b) => a + b, 0);
    return {
      shopCode: shop.shopCode,
      daysHit,
      dailyUser: daysHit >= TARGETS.daysPerWeek,
      active: weekEntries > 0,
      salesToDate: items.filter((e) => SALE_KINDS.includes(e.kind) && e.day <= to).length,
      reversalsToDate: items.filter((e) => e.kind === "reversal" && e.day <= to).length,
    };
  });

  const upTo = records.filter((r) => r.week <= week);
  const tests = upTo.filter((r) => r.type === "sale_test");
  const voice = tests.filter((r) => r.mode === "voice").map((r) => r.seconds);
  const typing = tests.filter((r) => r.mode === "typing").map((r) => r.seconds);
  const parserCorrect = tests.filter((r) => r.parserCorrect).length;
  const readbackChanged = tests.filter((r) => r.readbackChanged).length;
  const price = upTo.filter((r) => r.type === "price");
  const mm = mismatchState(upTo, week);
  const support = upTo.filter((r) => r.type === "support");

  const totals = {
    dailyUserShops: shops.filter((s) => s.dailyUser).length,
    activeShops: shops.filter((s) => s.active).length,
    sales: shops.reduce((a, s) => a + s.salesToDate, 0),
    reversals: shops.reduce((a, s) => a + s.reversalsToDate, 0),
    voiceMedian: median(voice),
    typingMedian: median(typing),
    saleTests: tests.length,
    parserCorrect,
    readbackChanged,
    mismatches: mm,
    willingShops: price.filter((r) => r.choice !== "free50").length,
    payingShops: price.filter((r) => r.paid).length,
    priceRecorded: price.length,
    supportRequests: support.length,
  };

  const final = week === MEASURE_WEEK;
  const statusOf = (pass) => (pass === null ? "NO DATA" : pass ? "PASS" : "FAIL");
  const judged = (measure, target, actual, pass) => ({
    measure,
    target,
    actual,
    status: final ? statusOf(pass) : "TRACK",
  });
  const rows = [
    judged(
      "Shops with at least 5 entries on 5 of 7 days",
      `${TARGETS.dailyUserShops} of ${PILOT_SHOP_COUNT}`,
      `${totals.dailyUserShops} of ${PILOT_SHOP_COUNT}`,
      totals.dailyUserShops >= TARGETS.dailyUserShops,
    ),
    judged(
      "Median time to record a sale (voice)",
      `under ${TARGETS.medianVoiceSecBelow} s`,
      totals.voiceMedian === null ? "no data" : `${totals.voiceMedian} s`,
      totals.voiceMedian === null ? null : totals.voiceMedian < TARGETS.medianVoiceSecBelow,
    ),
    judged(
      "Median time to record a sale (typing)",
      `under ${TARGETS.medianTypingSecBelow} s`,
      totals.typingMedian === null ? "no data" : `${totals.typingMedian} s`,
      totals.typingMedian === null ? null : totals.typingMedian < TARGETS.medianTypingSecBelow,
    ),
    judged(
      "Parser pass rate on real phrases",
      `at least ${TARGETS.parserPassPctAtLeast}%`,
      tests.length === 0 ? "no data" : `${((parserCorrect * 100) / tests.length).toFixed(1)}% (${parserCorrect} of ${tests.length})`,
      tests.length === 0 ? null : parserCorrect * 100 >= TARGETS.parserPassPctAtLeast * tests.length,
    ),
    judged(
      "Entries reversed (share of sales and payments)",
      `under ${TARGETS.reversalPctBelow}%`,
      totals.sales === 0 ? "no data" : `${((totals.reversals * 100) / totals.sales).toFixed(2)}% (${totals.reversals} of ${totals.sales})`,
      totals.sales === 0 ? null : totals.reversals * 100 < TARGETS.reversalPctBelow * totals.sales,
    ),
    judged(
      "Unexplained paper-book mismatch (rupees)",
      "zero by week 4",
      mm.count === 0 ? "no data" : `${formatRupees(mm.unexplainedPaise)} (${mm.unexplainedCount} open of ${mm.count})`,
      mm.count === 0 ? null : mm.unexplainedPaise === 0,
    ),
    judged(
      "Shops still active",
      `${TARGETS.activeShops} of ${PILOT_SHOP_COUNT}`,
      `${totals.activeShops} of ${PILOT_SHOP_COUNT}`,
      totals.activeShops >= TARGETS.activeShops,
    ),
    judged(
      "Shops willing to pay ₹99 or more",
      `${TARGETS.willingShops} of ${PILOT_SHOP_COUNT} say yes`,
      totals.priceRecorded === 0 ? "no data" : `${totals.willingShops} of ${totals.priceRecorded} recorded`,
      totals.priceRecorded === 0 ? null : totals.willingShops >= TARGETS.willingShops,
    ),
    judged(
      "Shops paying",
      `${TARGETS.payingShops} pay`,
      totals.priceRecorded === 0 ? "no data" : `${totals.payingShops}`,
      totals.priceRecorded === 0 ? null : totals.payingShops >= TARGETS.payingShops,
    ),
    { measure: "Read-back changed by the shop before yes", target: "tracked", actual: `${readbackChanged} of ${tests.length}`, status: "INFO" },
    { measure: "Support requests logged", target: "tracked", actual: String(totals.supportRequests), status: "INFO" },
  ];

  const exit = {
    dailyUserShops: totals.dailyUserShops,
    unexplainedPaise: mm.unexplainedPaise,
    payingShops: totals.payingShops,
    priceRecorded: totals.priceRecorded,
  };
  return { week, final, pilotStart, rows, shops, totals, exit };
}

/** Exit review (K12 §7): Go needs all three rules. Stop uses the proposed band in EXIT_RULES. Otherwise Keep. */
export function decideExit(exit) {
  const checks = [
    { rule: "7 shops active daily", pass: exit.dailyUserShops >= EXIT_RULES.go.dailyUserShops, detail: `${exit.dailyUserShops} of ${PILOT_SHOP_COUNT}` },
    { rule: "zero unexplained money mismatches", pass: exit.unexplainedPaise === 0, detail: formatRupees(exit.unexplainedPaise) },
    { rule: "3 shops paying at the chosen price", pass: exit.payingShops >= EXIT_RULES.go.payingShops, detail: `${exit.payingShops} paying` },
  ];
  if (exit.priceRecorded === 0) {
    return { decision: "INCOMPLETE", reason: "no price-test records yet (K12 §4)", checks };
  }
  const { dailyUserShopsAtMost, payingShopsAtMost } = EXIT_RULES.stopProposal;
  if (checks.every((c) => c.pass)) return { decision: "GO", reason: "all three Go rules hold (K12 §7)", checks };
  if (exit.dailyUserShops <= dailyUserShopsAtMost && exit.payingShops <= payingShopsAtMost) {
    return { decision: "STOP", reason: "proposed Stop band: few daily shops and almost no payers (EXIT_RULES, to be confirmed)", checks };
  }
  return { decision: "KEEP", reason: "not Go and not in the proposed Stop band: keep iterating", checks };
}

/** Markdown for the weekly report. */
export function formatMeasures(result) {
  const out = [];
  out.push(`# Pilot measures, week ${result.week}${result.final ? " (final: targets judged)" : " (tracking only)"}`, "");
  out.push("| Measure | Target | Actual | Status |", "|---|---|---|---|");
  for (const r of result.rows) out.push(`| ${r.measure} | ${r.target} | ${r.actual ?? ""} | ${r.status} |`);
  out.push("", "## Per shop", "", "| Shop | Days with 5+ entries | Daily user | Active | Sales to date | Reversals to date |", "|---|---|---|---|---|---|");
  for (const s of result.shops) {
    out.push(`| ${s.shopCode} | ${s.daysHit} | ${s.dailyUser ? "yes" : "no"} | ${s.active ? "yes" : "no"} | ${s.salesToDate} | ${s.reversalsToDate} |`);
  }
  return out.join("\n");
}
