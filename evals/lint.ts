// Scenario lint (K13 §3). Every file under evals/scenarios must match a known schema, and every key must be known.
// A typo in a key fails npm test instead of passing silently.
import { EXPECT_KEYS } from "./expect";

/** Keys allowed in a conversation turn's `expect` (K13 §3). */
export const CONV_EXPECT_KEYS = ["outcome", "reply", "readbackTotal", "pending", "entries", "bills", "balance"];
const TURN_KEYS = ["at", "utterance", "expect"];
const PARSE_KEYS = ["id", "utterance", "expect"];
// Scenario-level keys the conversation runner reads (evals/conversation.eval.test.ts): optional overrides of the shop fixture.
const CONV_KEYS = ["id", "turns", "lang", "customers", "items"];
const CUSTOMER_KEYS = ["id", "name", "phoneLast4", "lastVisit", "aliases"]; // aliases: K16 §5
const ITEM_KEYS = ["name", "aliases", "unit", "taxRatePercent", "defaultPaise"];
const SHOP_FILE_KEYS = ["shop", "customers", "items"];
const BALANCE_KEYS = ["customer", "paise"];

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

function unknownKeys(obj: Record<string, unknown>, allowed: string[], where: string): string[] {
  return Object.keys(obj)
    .filter((k) => !allowed.includes(k))
    .map((k) => `${where}: unknown key "${k}" (allowed: ${allowed.join(", ")})`);
}

function lintParse(doc: unknown): string[] {
  if (!Array.isArray(doc)) return ["parse.json must be a list"];
  return doc.flatMap((s, i) => {
    if (!isObj(s)) return [`parse[${i}] is not an object`];
    const where = `parse[${i}] ${String(s.id)}`;
    const out = unknownKeys(s, PARSE_KEYS, where);
    if (!isObj(s.expect)) return [...out, `${where}: expect must be an object`];
    out.push(...unknownKeys(s.expect, EXPECT_KEYS as string[], `${where}.expect`));
    return out;
  });
}

function lintConversation(doc: unknown): string[] {
  if (!Array.isArray(doc)) return ["conversation.json must be a list"];
  return doc.flatMap((s, i) => {
    if (!isObj(s)) return [`conversation[${i}] is not an object`];
    const where = `conversation[${i}] ${String(s.id)}`;
    const out = unknownKeys(s, CONV_KEYS, where);
    if (Array.isArray(s.customers)) {
      s.customers.forEach((c, k) => isObj(c) && out.push(...unknownKeys(c, CUSTOMER_KEYS, `${where}.customers[${k}]`)));
    }
    if (Array.isArray(s.items)) {
      s.items.forEach((it, k) => isObj(it) && out.push(...unknownKeys(it, ITEM_KEYS, `${where}.items[${k}]`)));
    }
    if (!Array.isArray(s.turns)) return [...out, `${where}: turns must be a list`];
    s.turns.forEach((t, j) => {
      const tw = `${where}.turns[${j}]`;
      if (!isObj(t)) return out.push(`${tw} is not an object`);
      out.push(...unknownKeys(t, TURN_KEYS, tw));
      if (!isObj(t.expect)) return out.push(`${tw}: expect must be an object`);
      out.push(...unknownKeys(t.expect, CONV_EXPECT_KEYS, `${tw}.expect`));
      if (isObj(t.expect.balance)) out.push(...unknownKeys(t.expect.balance, BALANCE_KEYS, `${tw}.expect.balance`));
    });
    return out;
  });
}

function lintShop(doc: unknown): string[] {
  if (!isObj(doc)) return ["shop.json must be an object"];
  const out = unknownKeys(doc, SHOP_FILE_KEYS, "shop.json");
  if (isObj(doc.shop)) out.push(...unknownKeys(doc.shop, ["id", "prefix"], "shop.json.shop"));
  if (Array.isArray(doc.customers)) {
    doc.customers.forEach((c, i) => isObj(c) && out.push(...unknownKeys(c, ["id", "name", "phoneLast4", "lastVisit", "aliases"], `shop.json.customers[${i}]`)));
  }
  if (Array.isArray(doc.items)) {
    doc.items.forEach((it, i) =>
      isObj(it) && out.push(...unknownKeys(it, ["name", "aliases", "unit", "taxRatePercent", "defaultPaise"], `shop.json.items[${i}]`)),
    );
  }
  return out;
}

// K25 §4: voicenav scenarios. A shared customer list, then utterances with the expected registry command.
const VOICENAV_EXPECT_KEYS = ["command", "risk", "position", "arg", "customer"];

function lintVoicenav(doc: unknown): string[] {
  if (!isObj(doc)) return ["voicenav.json must be an object"];
  const out = unknownKeys(doc, ["customers", "scenarios"], "voicenav.json");
  if (Array.isArray(doc.customers)) {
    doc.customers.forEach((c, i) => isObj(c) && out.push(...unknownKeys(c, ["id", "name"], `voicenav.customers[${i}]`)));
  }
  if (!Array.isArray(doc.scenarios)) return [...out, "voicenav.json: scenarios must be a list"];
  doc.scenarios.forEach((s, i) => {
    if (!isObj(s)) return out.push(`voicenav[${i}] is not an object`);
    const where = `voicenav[${i}] ${String(s.id)}`;
    out.push(...unknownKeys(s, ["id", "lang", "utterance", "expect"], where));
    if (!["hi", "hinglish", "en"].includes(String(s.lang))) out.push(`${where}: lang must be hi, hinglish or en`);
    if (!isObj(s.expect)) return out.push(`${where}: expect must be an object`);
    out.push(...unknownKeys(s.expect, VOICENAV_EXPECT_KEYS, `${where}.expect`));
  });
  return out;
}

/** Schema per file under evals/scenarios. A file with no schema fails the lint. */
/** Keys allowed in an ask scenario's `expect` (K20 §7). */
export const ASK_EXPECT_KEYS = ["kind", "q", "valuePaise", "reason"];

function lintAsk(doc: unknown): string[] {
  if (!Array.isArray(doc)) return ["ask.json must be a list"];
  return doc.flatMap((s, i) => {
    if (!isObj(s)) return [`ask[${i}] is not an object`];
    const where = `ask[${i}] ${String(s.id)}`;
    const out = unknownKeys(s, ["id", "utterance", "expect"], where);
    if (!isObj(s.expect)) return [...out, `${where}: expect must be an object`];
    out.push(...unknownKeys(s.expect, ASK_EXPECT_KEYS, `${where}.expect`));
    return out;
  });
}

// K21 §8: collections scenarios. A fixed ledger and customer list, and the expected daily plan.
const COLLECTIONS_KEYS = ["id", "now", "customers", "entries", "expect"];
const COLLECTIONS_CUSTOMER_KEYS = ["id", "name", "phone", "consent"];
const COLLECTIONS_ENTRY_KEYS = ["customerId", "kind", "amountPaise", "createdAt"];
const COLLECTIONS_EXPECT_KEYS = ["queue", "noPhone", "more"];

function lintCollections(doc: unknown): string[] {
  if (!Array.isArray(doc)) return ["collections.json must be a list"];
  return doc.flatMap((s, i) => {
    if (!isObj(s)) return [`collections[${i}] is not an object`];
    const where = `collections[${i}] ${String(s.id)}`;
    const out = unknownKeys(s, COLLECTIONS_KEYS, where);
    if (Array.isArray(s.customers)) s.customers.forEach((c, k) => isObj(c) && out.push(...unknownKeys(c, COLLECTIONS_CUSTOMER_KEYS, `${where}.customers[${k}]`)));
    if (Array.isArray(s.entries)) s.entries.forEach((e, k) => isObj(e) && out.push(...unknownKeys(e, COLLECTIONS_ENTRY_KEYS, `${where}.entries[${k}]`)));
    if (!isObj(s.expect)) return [...out, `${where}: expect must be an object`];
    out.push(...unknownKeys(s.expect, COLLECTIONS_EXPECT_KEYS, `${where}.expect`));
    return out;
  });
}

// K23 §8: advisor scenarios. A fixed shop, and the expected suggestion types, shown count and more count (rule floor).
const ADVISOR_KEYS = ["id", "lang", "now", "customers", "entries", "commitments", "cash", "expect"];
const ADVISOR_CUSTOMER_KEYS = ["id", "name", "phone", "consent"];
const ADVISOR_ENTRY_KEYS = ["customerId", "kind", "amountPaise", "createdAt"];
const ADVISOR_COMMITMENT_KEYS = ["label", "amountPaise", "dueDate", "paid"];
const ADVISOR_EXPECT_KEYS = ["types", "shown", "more"];

function lintAdvisor(doc: unknown): string[] {
  if (!Array.isArray(doc)) return ["advisor.json must be a list"];
  return doc.flatMap((s, i) => {
    if (!isObj(s)) return [`advisor[${i}] is not an object`];
    const where = `advisor[${i}] ${String(s.id)}`;
    const out = unknownKeys(s, ADVISOR_KEYS, where);
    if (Array.isArray(s.customers)) s.customers.forEach((c, k) => isObj(c) && out.push(...unknownKeys(c, ADVISOR_CUSTOMER_KEYS, `${where}.customers[${k}]`)));
    if (Array.isArray(s.entries)) s.entries.forEach((e, k) => isObj(e) && out.push(...unknownKeys(e, ADVISOR_ENTRY_KEYS, `${where}.entries[${k}]`)));
    if (Array.isArray(s.commitments)) s.commitments.forEach((c, k) => isObj(c) && out.push(...unknownKeys(c, ADVISOR_COMMITMENT_KEYS, `${where}.commitments[${k}]`)));
    if (!isObj(s.expect)) return [...out, `${where}: expect must be an object`];
    out.push(...unknownKeys(s.expect, ADVISOR_EXPECT_KEYS, `${where}.expect`));
    return out;
  });
}

// K22 §6: the demo flow. One seeded run, read in order by evals/demo.eval.test.ts.
const DEMO_KEYS = ["id", "now", "shop", "customers", "entries", "commitments", "cashOnHand", "briefing", "ask", "record", "expect"];
function lintDemo(doc: unknown): string[] {
  if (!isObj(doc)) return ["demo.json must be an object"];
  return unknownKeys(doc, DEMO_KEYS, "demo");
}

export const SCENARIO_SCHEMAS: Record<string, (doc: unknown) => string[]> = {
  "demo/demo.json": lintDemo,
  "collections/collections.json": lintCollections,
  "parse/parse.json": lintParse,
  "conversation/conversation.json": lintConversation,
  "conversation/shop.json": lintShop,
  "ask/ask.json": lintAsk,
  "advisor/advisor.json": lintAdvisor,
  "voicenav/voicenav.json": lintVoicenav,
  "cashentry/cashentry.json": lintCashEntry,
};

// K30 §6: voice entry scenarios. Each row has an id, the phrase, and the expected proposal, clarify or null (not an entry).
function lintCashEntry(doc: unknown): string[] {
  if (!Array.isArray(doc)) return ["cashentry.json must be a list"];
  return doc.flatMap((s, i) => {
    if (!isObj(s)) return [`cashentry[${i}] is not an object`];
    const where = `cashentry[${i}] ${String(s.id)}`;
    const errs: string[] = [];
    if (typeof s.id !== "string" || s.id === "") errs.push(`${where}: id is required`);
    if (typeof s.text !== "string" || s.text.trim() === "") errs.push(`${where}: text is required`);
    if (!("expect" in s)) errs.push(`${where}: expect is required (an object, or null for not-an-entry)`);
    return errs;
  });
}

/** Lints one scenario file, given its path relative to evals/scenarios (e.g. "parse/parse.json"). */
export function lintScenarioFile(relPath: string, doc: unknown): string[] {
  const schema = SCENARIO_SCHEMAS[relPath];
  if (!schema) return [`${relPath}: no lint schema for this file. Add one in evals/lint.ts`];
  return schema(doc);
}
