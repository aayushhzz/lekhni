import { describe, expect, it } from "vitest";
import { replyCardHtml, replyParts, spokenReply } from "./replyCard";

describe("structured voice reply (K29 voice-first sheet)", () => {
  it("takes the first line as the headline and the rest as points", () => {
    expect(replyParts("Bill ready\n- 2 kg atta\n• ₹100 udhaar")).toEqual({
      head: "Bill ready",
      points: ["2 kg atta", "₹100 udhaar"],
    });
  });

  it("keeps a leading quantity that is not a list marker", () => {
    expect(replyParts("Ramesh ko 2 kg atta")).toEqual({ head: "Ramesh ko 2 kg atta", points: [] });
    expect(replyParts("1 kg dal").head).toBe("1 kg dal");
  });

  it("reads the same lines in order, each ended with a full stop", () => {
    expect(spokenReply("Bill ready\n2 kg atta\n₹100 udhaar?")).toBe("Bill ready. 2 kg atta. ₹100 udhaar?");
  });

  it("prints nothing for an empty reply", () => {
    expect(replyCardHtml("  \n ")).toBe("");
  });

  it("escapes markup in the card", () => {
    const html = replyCardHtml("<b>Hi</b>\n<script>x</script>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });
});
