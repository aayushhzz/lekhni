// K17 §1.1. Sharing bill text: cancel is quiet, failure keeps the copy fallback.
import { describe, expect, it, vi } from "vitest";
import { shareText } from "./textShare";

const abort = () => Object.assign(new Error("cancelled"), { name: "AbortError" });

describe("shareText", () => {
  it("shares the text when the share sheet takes it", async () => {
    const copy = vi.fn(async () => {});
    const share = vi.fn(async () => {});
    expect(await shareText("bill", { share, copy })).toBe("shared");
    expect(copy).not.toHaveBeenCalled();
  });

  it("is quiet when the user cancels the share sheet", async () => {
    const copy = vi.fn(async () => {});
    expect(await shareText("bill", { share: async () => { throw abort(); }, copy })).toBe("cancelled");
    expect(copy).not.toHaveBeenCalled();
  });

  it("falls back to copying when the share fails, and says so", async () => {
    const copy = vi.fn(async () => {});
    const r = await shareText("bill", { share: async () => { throw new Error("denied"); }, copy });
    expect(r).toBe("share_failed_copied");
    expect(copy).toHaveBeenCalledWith("bill");
  });

  it("copies straight away when there is no share sheet", async () => {
    expect(await shareText("bill", { copy: async () => {} })).toBe("copied");
  });

  it("reports copy_failed when the clipboard is blocked too", async () => {
    const r = await shareText("bill", { copy: async () => { throw new Error("blocked"); } });
    expect(r).toBe("copy_failed");
  });
});
