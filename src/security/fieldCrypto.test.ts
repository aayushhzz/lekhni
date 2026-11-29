// K11 §3: field encryption round-trips, is bound to shop and field, and fails closed without a key.
import { describe, expect, it } from "vitest";
import { decryptField, encryptField, FieldCryptoError, unconfiguredKeyProvider } from "./fieldCrypto";
import { emptyTestKeyProvider, testKeyProvider } from "./testkit";

const keys = testKeyProvider();

describe("field encryption (K11 §3)", () => {
  it("round-trips a phone number and a name", async () => {
    const p = await encryptField(keys, "shop-1", "phone", "+919876543210");
    const n = await encryptField(keys, "shop-1", "name", "Ramesh Kumar");
    expect(await decryptField(keys, "shop-1", "phone", p)).toBe("+919876543210");
    expect(await decryptField(keys, "shop-1", "name", n)).toBe("Ramesh Kumar");
  });

  it("stores ciphertext, not the plaintext", async () => {
    const env = await encryptField(keys, "shop-1", "phone", "+919876543210");
    expect(env).not.toContain("9876543210");
    expect(env.startsWith("v1.")).toBe(true);
  });

  it("uses a fresh IV, so the same value gives different envelopes", async () => {
    const a = await encryptField(keys, "shop-1", "name", "Asha");
    const b = await encryptField(keys, "shop-1", "name", "Asha");
    expect(a).not.toBe(b);
  });

  it("refuses to decrypt under another shop's key", async () => {
    const env = await encryptField(keys, "shop-1", "phone", "+919876543210");
    await expect(decryptField(keys, "shop-2", "phone", env)).rejects.toBeInstanceOf(FieldCryptoError);
  });

  it("refuses a value moved to another field", async () => {
    const env = await encryptField(keys, "shop-1", "phone", "+919876543210");
    await expect(decryptField(keys, "shop-1", "name", env)).rejects.toBeInstanceOf(FieldCryptoError);
  });

  it("refuses tampered ciphertext", async () => {
    const env = await encryptField(keys, "shop-1", "name", "Asha");
    const [v, iv, ct] = env.split(".");
    const flipped = ct.slice(0, -2) + (ct.slice(-2) === "AA" ? "BB" : "AA");
    await expect(decryptField(keys, "shop-1", "name", [v, iv, flipped].join("."))).rejects.toBeInstanceOf(FieldCryptoError);
  });

  it("refuses an unknown envelope format", async () => {
    await expect(decryptField(keys, "shop-1", "name", "plain text")).rejects.toBeInstanceOf(FieldCryptoError);
  });

  it("fails closed with no key provider (production stub)", async () => {
    await expect(encryptField(unconfiguredKeyProvider, "shop-1", "phone", "+919876543210")).rejects.toThrow(/key store not built/);
  });

  it("fails closed when a shop has no key", async () => {
    await expect(encryptField(emptyTestKeyProvider, "shop-1", "name", "Asha")).rejects.toThrow(/no test key/);
  });
});
