import { describe, expect, it } from "vitest";
import { billFileName, shareBill, type BillShare, type ShareEnv } from "./share";

const bill: BillShare = {
  pdf: new Uint8Array([0x25, 0x50, 0x44, 0x46]), // "%PDF"
  fileName: "bill-KB-2026-27-0001.pdf",
  text: "Bill KB/2026-27/0001\nTotal: ₹15.00",
  title: "Bill KB/2026-27/0001",
};

function env(over: Partial<ShareEnv> & { downloads?: string[] } = {}) {
  const downloads: string[] = [];
  const calls: unknown[] = [];
  const e: ShareEnv = {
    download: (blob, fileName) => {
      expect(blob.type).toBe("application/pdf");
      downloads.push(fileName);
    },
    ...over,
  };
  return { e, downloads, calls };
}

describe("shareBill (K07 §3)", () => {
  it("shares the PDF as a file when the browser can share files", async () => {
    const shared: { files?: File[]; text?: string }[] = [];
    const { e, downloads } = env({
      canShare: () => true,
      share: async (d) => { shared.push(d); },
    });
    const r = await shareBill(bill, e);
    expect(r).toEqual({ method: "share-file" });
    expect(shared[0].files?.[0].name).toBe("bill-KB-2026-27-0001.pdf");
    expect(shared[0].files?.[0].type).toBe("application/pdf");
    expect(downloads).toEqual([]);
  });

  it("shares the text when the browser can share but not files", async () => {
    const shared: { files?: File[]; text?: string }[] = [];
    const { e, downloads } = env({
      canShare: () => false,
      share: async (d) => { shared.push(d); },
    });
    const r = await shareBill(bill, e);
    expect(r).toEqual({ method: "share-text" });
    expect(shared[0].files).toBeUndefined();
    expect(shared[0].text).toBe(bill.text);
    expect(downloads).toEqual([]);
  });

  it("falls back to a download when there is no Web Share API", async () => {
    const { e, downloads } = env();
    const r = await shareBill(bill, e);
    expect(r).toEqual({ method: "download", fileName: "bill-KB-2026-27-0001.pdf" });
    expect(downloads).toEqual(["bill-KB-2026-27-0001.pdf"]);
  });

  it("a cancelled share sheet is not an error and does not download", async () => {
    const { e, downloads } = env({
      canShare: () => true,
      share: async () => { throw Object.assign(new Error("cancelled"), { name: "AbortError" }); },
    });
    expect(await shareBill(bill, e)).toEqual({ method: "cancelled" });
    expect(downloads).toEqual([]);
  });

  it("any other share failure falls back to a download so the bill is not lost", async () => {
    const { e, downloads } = env({
      canShare: () => true,
      share: async () => { throw new TypeError("not allowed"); },
    });
    expect(await shareBill(bill, e)).toEqual({ method: "download", fileName: "bill-KB-2026-27-0001.pdf" });
    expect(downloads).toEqual(["bill-KB-2026-27-0001.pdf"]);
  });

  it("makes no network call on any path", async () => {
    const realFetch = globalThis.fetch;
    let fetched = 0;
    globalThis.fetch = (async () => { fetched++; throw new Error("no network in share"); }) as typeof fetch;
    try {
      await shareBill(bill, env().e);
      await shareBill(bill, env({ canShare: () => true, share: async () => {} }).e);
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(fetched).toBe(0);
  });
});

describe("billFileName", () => {
  it("turns the bill number into a safe file name", () => {
    expect(billFileName("KB/2026-27/0001")).toBe("bill-KB-2026-27-0001.pdf");
    expect(billFileName("KB/2026-27/0012")).toBe("bill-KB-2026-27-0012.pdf");
  });
});
