#!/usr/bin/env node
// Release gate (specs/K13 §1, K12 §2). Hard checks fail the gate; PENDING items need a human record in docs/.
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { gateReason, gateStatus } from "./gate-lib.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const sh = (c) => { try { return execSync(c, { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return ""; } };
const results = [];
const add = (status, name, detail = "") => results.push({ status, name, detail });

// Hard checks
// Include both tracked and untracked non-ignored files so uncommitted repos are still scanned.
const files = [...new Set(sh("git ls-files --cached --others --exclude-standard").split("\n").filter(Boolean))];
const envFiles = files.filter((f) => /(^|\/)\.env(\.[^/]+)?$/.test(f) && !/(^|\/)\.env\.example$/.test(f));
add(envFiles.length ? "FAIL" : "PASS", ".env files are not tracked or unignored", envFiles.join(", "));
const secret = /(sk-ant-[\w-]{20,}|sk-[A-Za-z0-9]{32,}|AIza[\w-]{30,}|ghp_\w{30,}|github_pat_\w{20,}|AKIA[0-9A-Z]{16}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----)/;
const leaks = files.filter(
  (f) => f !== "scripts/gate.mjs" && !/\.(lock|png|jpg|pdf|traineddata)$/.test(f) && fs.existsSync(path.join(ROOT, f)) && secret.test(fs.readFileSync(path.join(ROOT, f), "utf8")),
);
add(leaks.length ? "FAIL" : "PASS", "no secret-looking strings in repo files", leaks.join(", "));
const hasSpecs = fs.existsSync(path.join(ROOT, "specs/README.md"));
add(hasSpecs ? "PASS" : "FAIL", "spec index exists");

// Tax config freshness check (K02 §5, K13 §1): verifiedOn must be valid YYYY-MM-DD within 180 days once set.
const taxFile = path.join(ROOT, "src/config/tax.ts");
if (fs.existsSync(taxFile)) {
  const taxSrc = fs.readFileSync(taxFile, "utf8");
  const matches = [...taxSrc.matchAll(/verifiedOn:\s*(null|"([^"]*)")/g)];
  const nowMs = Date.now();
  const maxAgeMs = 180 * 86_400_000;
  let anyNull = false;
  const badDates = [];
  for (const m of matches) {
    if (m[1] === "null") {
      anyNull = true;
      continue;
    }
    const val = m[2];
    const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val);
    const ms = dm ? Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3])) : Number.NaN;
    const d = Number.isFinite(ms) ? new Date(ms) : null;
    const validCal = d !== null && d.getUTCFullYear() === Number(dm[1]) && d.getUTCMonth() === Number(dm[2]) - 1 && d.getUTCDate() === Number(dm[3]);
    if (!validCal || nowMs - ms < 0 || nowMs - ms > maxAgeMs) badDates.push(val || "(empty)");
  }
  if (badDates.length) add("FAIL", "tax config verifiedOn dates are valid and within 180 days", badDates.join(", "));
  else if (anyNull || matches.length === 0) add("PENDING", "tax config verifiedOn dates filled (G1)", "src/config/tax.ts");
  else add("PASS", "tax config verifiedOn dates are valid and within 180 days");
}

// Pilot gates (K12 §2): each needs a non-empty recorded artefact in docs/. Pending until the human records it.
const gates = [
  ["G1", "accountant has verified tax config", "docs/tax-review.md"],
  ["G2", "lawyer has reviewed processor agreement and consent", "docs/legal-review.md"],
  ["G3", "UPI link format checked against NPCI docs", "docs/upi-check.md"],
  ["G4", "speech provider measured and chosen", "docs/speech-measurement.md"],
  ["G5", "harness gate green on release build", "docs/release-gate.md"],
  ["G6", "offline test on a real phone passed", "docs/offline-test.md"],
  ["G7", "WhatsApp templates approved and API pricing checked (before K15 Phase B)", "docs/pilot-review.md"],
];
for (const [id, name, file] of gates) {
  const full = path.join(ROOT, file);
  const text = fs.existsSync(full) ? fs.readFileSync(full, "utf8") : "";
  // Every gate needs a signed sign-off (ticked PASSED box, no blanks). Existence alone is PENDING.
  const status = gateStatus(text);
  add(status, `${id} ${name}`, status === "PASS" ? file : `${file} (${gateReason(text)})`);
}

// T-unit and T-parse / T-conv (K13 §1): the release gate runs the same tiers as the commands.
function tier(name, cmd, okPattern) {
  try {
    const out = execSync(cmd, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, EVAL_PROVIDER: "" } }).toString();
    add("PASS", name, (out.match(okPattern) ?? [""])[0].trim());
  } catch {
    add("FAIL", name, `\`${cmd}\` failed`);
  }
}
tier("T-unit: npm test green", "npm test", /Tests\s+\d+ passed[^\n]*/);
tier("T-parse and T-conv: npm run eval green", "npm run eval", /EVAL \d+\/\d+[^\n]*/g);

let failed = 0;
for (const r of results) {
  if (r.status === "FAIL") failed++;
  console.log(`${r.status.padEnd(7)} ${r.name}${r.detail ? `  — ${r.detail}` : ""}`);
}
const pending = results.filter((r) => r.status === "PENDING").length;
console.log(failed ? `\n${failed} hard check(s) failed.` : `\nHard checks pass. ${pending} pilot gate(s) pending.`);
process.exit(failed ? 1 : 0);
