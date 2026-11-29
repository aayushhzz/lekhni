import { describe, expect, it } from "vitest";
import { gateReason, gateStatus } from "../../scripts/gate-lib.mjs";

// Shaped like docs/legal-review.md and docs/speech-measurement.md before sign-off.
const template = `# Review
- Reviewer: ____________________
- Date: ____________________

## 6. Sign-off
- Gate status: [ ] PENDING  [ ] PASSED (record date and reviewer above)
- Signature: ____________________`;

describe("pilot gate status (K12 §2): a blank or template file is PENDING", () => {
  it("a template with blanks and no ticked box is PENDING", () => {
    expect(gateStatus(template)).toBe("PENDING");
    expect(gateReason(template)).toMatch(/unfilled blanks/);
  });

  it("an empty or missing file is PENDING, never PASS on existence", () => {
    expect(gateStatus("")).toBe("PENDING");
    expect(gateStatus("   \n")).toBe("PENDING");
    expect(gateStatus(undefined as unknown as string)).toBe("PENDING");
    expect(gateReason("")).toBe("missing or empty");
  });

  it("a file with prose but no sign-off is PENDING", () => {
    expect(gateStatus("Speech provider measured. Results below.")).toBe("PENDING");
  });

  it("a ticked PASSED box with blanks still left is PENDING", () => {
    expect(gateStatus(`${template.replace("[ ] PENDING  [ ] PASSED", "[x] PASSED")}`)).toBe("PENDING");
  });

  it("a fully filled and ticked file is PASS", () => {
    const signed = `- Reviewer: Asha Rao, CA\n- Date: 2026-12-20\n## Sign-off\n- Gate status: [x] PASSED`;
    expect(gateStatus(signed)).toBe("PASS");
    expect(gateReason(signed)).toBe("");
  });
});
