// K17 §3.1 and §6.3. Guards over the UI source: every empty catch says why it is safe to ignore,
// and no money path in src/ui uses float parsing or fixed-point formatting.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(__dirname);
const sources = readdirSync(DIR)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"))
  .map((f) => ({ f, text: readFileSync(join(DIR, f), "utf8") }));

// A catch whose body holds only comments. Body text is captured without nested braces.
const EMPTY_CATCH = /catch\s*(\([^)]*\))?\s*\{([^{}]*)\}/g;

describe("empty catch blocks (K17 §3.1)", () => {
  it("every catch with an empty body has a why comment of at least three words", () => {
    const bad: string[] = [];
    for (const { f, text } of sources) {
      for (const m of text.matchAll(EMPTY_CATCH)) {
        const body = m[2];
        const code = body.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "").trim();
        if (code !== "") continue;   // the catch does something: it is not silent
        const comment = [...body.matchAll(/\/\*([\s\S]*?)\*\/|\/\/([^\n]*)/g)]
          .map((c) => (c[1] ?? c[2] ?? "").trim())
          .join(" ");
        const words = comment.split(/\s+/).filter(Boolean);
        if (!/^why:/i.test(comment) || words.length < 4) bad.push(`${f}: ${m[0].replace(/\s+/g, " ")}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("money in the UI is never a float (K17 §6.3)", () => {
  it("src/ui has no toFixed( or parseFloat( call", () => {
    const hits = sources.flatMap(({ f, text }) =>
      text.split("\n").flatMap((line, i) => (/toFixed\(|parseFloat\(/.test(line) ? [`${f}:${i + 1}`] : [])));
    expect(hits).toEqual([]);
  });
});
