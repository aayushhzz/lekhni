// TEST ONLY. Not used by the app. Gives fixed bytes per shop so encryption tests are deterministic. These are not
// secrets: they are fixtures derived from the shop id, and no real key or key storage exists in this build.
import type { KeyProvider } from "./fieldCrypto";

export function testKeyProvider(): KeyProvider {
  return {
    async keyFor(shopId: string) {
      const out = new Uint8Array(32);
      for (let i = 0; i < 32; i++) out[i] = (shopId.charCodeAt(i % shopId.length) ^ (i * 37)) & 0xff;
      return out;
    },
  };
}

/** Returns no key for any shop, to test the fail-closed path. */
export const emptyTestKeyProvider: KeyProvider = {
  async keyFor(shopId: string) {
    throw new Error(`no test key for ${shopId}`);
  },
};
