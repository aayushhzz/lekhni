// `npm run eval` — K25 §4 voicenav tier: utterances through the command registry (src/voice/commands.ts).
// No model, no network, no speech. Each scenario states the expected command id (or null), risk, position, filter arg or customer.
import fs from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { matchVoiceCommand, type VoiceCustomerRef } from "../src/voice/commands";

interface VoiceNavScenario {
  id: string;
  lang: "hi" | "hinglish" | "en";
  utterance: string;
  expect: { command?: string | null; risk?: string; position?: number; arg?: string; customer?: string | null };
}
interface VoiceNavFile {
  customers: VoiceCustomerRef[];
  scenarios: VoiceNavScenario[];
}

const file: VoiceNavFile = JSON.parse(fs.readFileSync(path.join(__dirname, "scenarios/voicenav/voicenav.json"), "utf8"));
const results: { id: string; passed: boolean }[] = [];

describe("K25 voicenav registry", () => {
  it("has at least 60 scenarios across hi, hinglish and en", () => {
    expect(file.scenarios.length).toBeGreaterThanOrEqual(60);
    for (const lang of ["hi", "hinglish", "en"]) {
      expect(file.scenarios.some((s) => s.lang === lang), lang).toBe(true);
    }
  });

  for (const s of file.scenarios) {
    it(`${s.id}: "${s.utterance}"`, () => {
      const got = matchVoiceCommand(s.utterance, file.customers);
      const problems: string[] = [];
      if (s.expect.command !== undefined && (got?.id ?? null) !== s.expect.command) {
        problems.push(`command: want ${s.expect.command}, got ${got?.id ?? null}`);
      }
      if (s.expect.risk !== undefined && got?.risk !== s.expect.risk) problems.push(`risk: want ${s.expect.risk}, got ${got?.risk}`);
      if (s.expect.position !== undefined && got?.position !== s.expect.position) {
        problems.push(`position: want ${s.expect.position}, got ${got?.position}`);
      }
      if (s.expect.arg !== undefined && got?.arg !== s.expect.arg) problems.push(`arg: want ${s.expect.arg}, got ${got?.arg}`);
      if (s.expect.customer !== undefined) {
        const name = got?.action?.type === "open_customer" ? got.action.customerName : null;
        if (name !== s.expect.customer) problems.push(`customer: want ${s.expect.customer}, got ${name}`);
      }
      results.push({ id: s.id, passed: problems.length === 0 });
      expect(problems).toEqual([]);
    });
  }

  afterAll(() => {
    const passed = results.filter((r) => r.passed).length;
    console.log(`\nEVAL ${passed}/${results.length} voicenav scenarios passed`);
  });
});
