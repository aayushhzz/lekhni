// K07 §3. Share a bill from the device. Web Share API when the browser has it, otherwise a file download.
// No network call: the bytes never leave the phone unless the user picks an app in the share sheet.
// The environment is passed in so the logic can be tested without a browser.

export interface ShareEnv {
  share?: (data: { title?: string; text?: string; files?: File[] }) => Promise<void>;
  canShare?: (data: { files?: File[] }) => boolean;
  download: (blob: Blob, fileName: string) => void;
}

export type ShareResult =
  | { method: "share-file" }
  | { method: "share-text" }
  | { method: "download"; fileName: string }
  | { method: "cancelled" };

export interface BillShare {
  pdf: Uint8Array;
  fileName: string;   // e.g. "bill-KB-2026-27-0001.pdf"
  text: string;       // plain-text version for SMS or apps that take no file
  title: string;
}

/** Browser environment: navigator.share / canShare when present, and a download through a temporary link. */
export function browserShareEnv(): ShareEnv {
  const nav = (globalThis as { navigator?: Navigator }).navigator;
  return {
    share: nav?.share ? (d) => nav.share(d) : undefined,
    canShare: nav?.canShare ? (d) => nav.canShare(d) : undefined,
    download: (blob, fileName) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      // Revoke after the click has been handled.
      setTimeout(() => URL.revokeObjectURL(url), 0);
    },
  };
}

function isAbort(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { name?: string }).name === "AbortError";
}

/** Shares the PDF as a file when the browser can; falls back to the text; falls back to a download. */
export async function shareBill(b: BillShare, env: ShareEnv): Promise<ShareResult> {
  const file = new File([b.pdf as BlobPart], b.fileName, { type: "application/pdf" });
  const fileData = { title: b.title, files: [file] };

  if (env.share) {
    const canFile = env.canShare ? env.canShare({ files: [file] }) : false;
    try {
      if (canFile) {
        await env.share(fileData);
        return { method: "share-file" };
      }
      await env.share({ title: b.title, text: b.text });
      return { method: "share-text" };
    } catch (e) {
      if (isAbort(e)) return { method: "cancelled" };
      // Any other share failure: fall through to the download so the bill is not lost.
    }
  }

  env.download(new Blob([b.pdf as BlobPart], { type: "application/pdf" }), b.fileName);
  return { method: "download", fileName: b.fileName };
}

/** File name from the bill number: "KB/2026-27/0001" → "bill-KB-2026-27-0001.pdf". */
export function billFileName(billNumber: string): string {
  return `bill-${billNumber.replace(/[^A-Za-z0-9-]+/g, "-")}.pdf`;
}
