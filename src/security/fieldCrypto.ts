// K11 §3. Encrypts phone numbers and customer names at rest, with a per-shop key. The key comes from a KeyProvider,
// so no key lives in this code. The production key store is not built (stub below); tests use testkit.ts.
// shortcut: AES-GCM with a random 96-bit IV per value; no key rotation yet, upgrade with the key store.

export type FieldName = "phone" | "name";

export interface KeyProvider {
  /** Raw 256-bit key for one shop. Throws if the shop has no key. */
  keyFor(shopId: string): Promise<Uint8Array>;
}

export class FieldCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FieldCryptoError";
  }
}

/** Stub for production until the managed key store exists (K11 §3). Every call fails closed. */
export const unconfiguredKeyProvider: KeyProvider = {
  async keyFor() {
    throw new FieldCryptoError("no key provider configured: key store not built (K11 §3)");
  },
};

const VERSION = "v1";
const enc = new TextEncoder();
const dec = new TextDecoder();

const toB64 = (b: Uint8Array): string => btoa(String.fromCharCode(...b));
const fromB64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function importKey(raw: Uint8Array, usage: "encrypt" | "decrypt"): Promise<CryptoKey> {
  if (raw.length !== 32) throw new FieldCryptoError("key must be 256 bits");
  return crypto.subtle.importKey("raw", raw as BufferSource, "AES-GCM", false, [usage]);
}

/** Binds the ciphertext to its shop and field, so a value cannot be moved to another shop or field. */
const aad = (shopId: string, field: FieldName): BufferSource => enc.encode(`${shopId}|${field}`) as BufferSource;

/** Returns `v1.<iv>.<ciphertext>` (base64). */
export async function encryptField(keys: KeyProvider, shopId: string, field: FieldName, plaintext: string): Promise<string> {
  const key = await importKey(await keys.keyFor(shopId), "encrypt");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(shopId, field) }, key, enc.encode(plaintext)),
  );
  return [VERSION, toB64(iv), toB64(ct)].join(".");
}

export async function decryptField(keys: KeyProvider, shopId: string, field: FieldName, envelope: string): Promise<string> {
  const parts = envelope.split(".");
  if (parts.length !== 3 || parts[0] !== VERSION) throw new FieldCryptoError("unknown envelope format");
  const key = await importKey(await keys.keyFor(shopId), "decrypt");
  try {
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64(parts[1]) as BufferSource, additionalData: aad(shopId, field) },
      key,
      fromB64(parts[2]) as BufferSource,
    );
    return dec.decode(pt);
  } catch {
    throw new FieldCryptoError("could not decrypt: wrong key, wrong shop or wrong field, or data changed");
  }
}
