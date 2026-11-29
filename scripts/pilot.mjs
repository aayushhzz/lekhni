#!/usr/bin/env node
// Pilot CLI (K12). Appends support requests, sales tests, price choices and paper-book mismatches to a local
// append-only log, checks the log, and prints the weekly measures and the exit decision. No network, no personal data.
import fs from "node:fs";
import path from "node:path";
import {
  MEASURE_WEEK,
  checkLog,
  checkPriceRecords,
  computeMeasures,
  decideExit,
  formatMeasures,
  isWeek,
  rupeesToPaise,
  validateExport,
} from "./pilot/lib.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const DEFAULT_LOG = path.join(ROOT, "pilot", "local", "pilot-log.jsonl");

const USAGE = `usage:
  node scripts/pilot.mjs log support --shop S01 --week 2 --area voice --question "..."
  node scripts/pilot.mjs log sale-test --shop S01 --week 1 --mode voice --seconds 12.5 --parser-correct yes --readback-changed no [--phrase "..."]
  node scripts/pilot.mjs log price --shop S01 --week 3 --choice pay99 --paid yes --reason fair [--note "..."]
  node scripts/pilot.mjs log mismatch --shop S01 --week 2 --paper 1234.50 --app 1200 [--note "..."]
  node scripts/pilot.mjs log resolve --shop S01 --week 3 --id mm-001 --cause timing_cutoff [--note "..."]
  node scripts/pilot.mjs check [--log FILE]
  node scripts/pilot.mjs measures --export FILE --week 4 [--log FILE]
  node scripts/pilot.mjs review --export FILE --week 4 [--log FILE]
  node scripts/pilot.mjs price-check FILE.json`;

const LOG_TYPES = { support: "support", "sale-test": "sale_test", price: "price", mismatch: "mismatch", resolve: "mismatch_resolution" };

function parseArgs(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      pos.push(a);
      continue;
    }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) flags[a.slice(2)] = true;
    else {
      flags[a.slice(2)] = next;
      i++;
    }
  }
  return { pos, flags };
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

function readLog(file) {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((line, i) => {
      try {
        return JSON.parse(line);
      } catch {
        return fail(`log line ${i + 1} is not valid JSON`);
      }
    });
}

const yesNo = (v) => (typeof v === "string" ? (v === "yes" ? true : v === "no" ? false : v) : undefined);
const clean = (obj) => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));

function buildRecord(type, f, existing, base) {
  switch (type) {
    case "support":
      return { ...base, area: f.area, question: f.question };
    case "sale_test":
      return {
        ...base,
        mode: f.mode,
        seconds: Number(f.seconds),
        parserCorrect: yesNo(f["parser-correct"]),
        readbackChanged: yesNo(f["readback-changed"]),
        phrase: f.phrase,
      };
    case "price":
      return { ...base, choice: f.choice, paid: yesNo(f.paid), reason: f.reason, note: f.note };
    case "mismatch": {
      const n = existing.filter((r) => r.type === "mismatch").length + 1;
      return {
        ...base,
        id: `mm-${String(n).padStart(3, "0")}`,
        paperPaise: rupeesToPaise(f.paper),
        appPaise: rupeesToPaise(f.app),
        note: f.note,
      };
    }
    case "mismatch_resolution":
      return { ...base, resolves: f.id, cause: f.cause, note: f.note };
  }
}

function logCmd(kind) {
  const type = LOG_TYPES[kind];
  if (!type) fail(USAGE);
  const file = logFile();
  const existing = readLog(file);
  const base = { type, at: new Date().toISOString(), shopCode: flags.shop, week: Number(flags.week) };
  const rec = clean(buildRecord(type, flags, existing, base));
  const problems = checkLog([...existing, rec]);
  if (problems.length) fail(`not saved:\n- ${problems.join("\n- ")}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(rec) + "\n");
  console.log(`saved ${type} for ${rec.shopCode}, week ${rec.week}${rec.id ? ` (${rec.id})` : ""} to ${file}`);
  if (rec.phrase) console.log("Check the phrase has no real customer name. Use a sample name if one is there.");
}

function checkCmd() {
  const records = readLog(logFile());
  const problems = checkLog(records);
  const counts = records.reduce((m, r) => m.set(r.type, (m.get(r.type) ?? 0) + 1), new Map());
  console.log(`${records.length} records: ${[...counts].map(([t, c]) => `${t} ${c}`).join(", ") || "none"}`);
  if (problems.length) fail(`problems:\n- ${problems.join("\n- ")}`);
  console.log("log is valid");
}

function measuresCmd(review) {
  if (!flags.export) fail(`--export FILE is required\n${USAGE}`);
  let exportDoc;
  try {
    exportDoc = JSON.parse(fs.readFileSync(path.resolve(flags.export), "utf8"));
  } catch {
    fail("export file is missing or not valid JSON");
  }
  const exportProblems = validateExport(exportDoc);
  if (exportProblems.length) fail(`export problems:\n- ${exportProblems.join("\n- ")}`);
  const week = flags.week === undefined ? MEASURE_WEEK : Number(flags.week);
  if (!isWeek(week)) fail("--week must be 1 to 4");
  const records = readLog(logFile());
  const logProblems = checkLog(records);
  if (logProblems.length) fail(`log problems (run check):\n- ${logProblems.join("\n- ")}`);
  const result = computeMeasures({ exportDoc, records, week });
  if (!review) {
    console.log(formatMeasures(result));
    return;
  }
  const d = decideExit(result.exit);
  if (week !== MEASURE_WEEK) console.log(`Note: the exit review is meant for week ${MEASURE_WEEK}.`);
  console.log(`Decision: ${d.decision}. ${d.reason}.\n`);
  for (const c of d.checks) console.log(`- [${c.pass ? "x" : " "}] ${c.rule} (${c.detail})`);
}

function priceCheckCmd(file) {
  if (!file) fail(USAGE);
  let data;
  try {
    data = JSON.parse(fs.readFileSync(path.resolve(file), "utf8"));
  } catch {
    fail("price file is missing or not valid JSON");
  }
  const { problems, summary } = checkPriceRecords(Array.isArray(data) ? data : [data]);
  if (problems.length) fail(`price records have problems:\n- ${problems.join("\n- ")}`);
  console.log(`price records valid: ${summary.shops} shops, ${summary.willing} willing, ${summary.paying} paying`);
  console.log(`by choice: pay99 ${summary.byChoice.pay99}, pay199 ${summary.byChoice.pay199}, free50 ${summary.byChoice.free50}`);
}

const { pos, flags } = parseArgs(process.argv.slice(2));
const logFile = () => (flags.log ? path.resolve(flags.log) : DEFAULT_LOG);
const cmd = pos[0];

if (cmd === "log") logCmd(pos[1]);
else if (cmd === "check") checkCmd();
else if (cmd === "measures") measuresCmd(false);
else if (cmd === "review") measuresCmd(true);
else if (cmd === "price-check") priceCheckCmd(pos[1]);
else fail(USAGE);
