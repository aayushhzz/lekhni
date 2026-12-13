// Structured voice reply: one headline and short points. The sheet shows it and the voice reads the same text.
// Pure: parsing only. replyCardHtml escapes everything it prints.
const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface ReplyParts {
  head: string;
  points: string[];
}

/** The first non-empty line is the headline; the rest are points. Bullet marks ("- ", "• ", "1. ") are stripped. */
export function replyParts(text: string): ReplyParts {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, "").trim())
    .filter((l) => l !== "");
  if (lines.length === 0) return { head: "", points: [] };
  return { head: lines[0], points: lines.slice(1) };
}

/** What the voice reads: the card's lines in order, each ended with a full stop so the pauses match the card. */
export function spokenReply(text: string): string {
  const { head, points } = replyParts(text);
  return [head, ...points].filter((l) => l !== "").map((l) => (/[.!?।]$/.test(l) ? l : `${l}.`)).join(" ");
}

export function replyCardHtml(text: string): string {
  const { head, points } = replyParts(text);
  if (!head) return "";
  const list = points.length > 0 ? `<ul class="reply-points">${points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>` : "";
  return `<div class="reply-card"><p class="reply-head">${esc(head)}</p>${list}</div>`;
}
