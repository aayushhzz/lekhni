// K11 §4: app code logs only through createLogger (logger.ts), which refuses phone numbers, names, transcripts and
// amounts. A raw console call would skip that check, so none are allowed in app source (tests excluded).
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sourceFiles(p);
    return name.endsWith(".ts") && !name.endsWith(".test.ts") ? [p] : [];
  });
}

describe("no raw console output in app code (K11 §4)", () => {
  it("every src module leaves logging to createLogger", () => {
    const srcDir = fileURLToPath(new URL("..", import.meta.url));
    const files = sourceFiles(srcDir);
    expect(files.length).toBeGreaterThan(50);
    const offenders = files.filter((f) => /\bconsole\.\w+\s*\(/.test(readFileSync(f, "utf8")));
    expect(offenders.map((f) => f.slice(srcDir.length))).toEqual([]);
  });
});
