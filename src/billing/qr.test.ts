import { describe, expect, it } from "vitest";
import { qrSvg } from "./qr";

describe("qrSvg", () => {
  it("renders a valid SVG with quiet zone and dark modules for a UPI link", () => {
    const svg = qrSvg("upi://pay?pa=sharmakirana@upi&pn=Sharma%20Kirana&am=250.00&cu=INR&tn=SK/2026-27/0001");
    expect(svg.startsWith('<svg class="qr-svg"')).toBe(true);
    expect(svg).toContain('viewBox="0 0 ');
    expect(svg).toContain('<path d="M2,2h1v1h-1z');
    expect(svg).toContain("</svg>");
  });

  it("throws when payload exceeds V8 capacity", () => {
    expect(() => qrSvg("a".repeat(250))).toThrow();
  });
});
