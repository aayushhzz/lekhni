// K11 §3: delete-all clears only this app's keys, needs the owner and an explicit confirmation.
import { describe, expect, it } from "vitest";
import { AuthError } from "../auth/types";
import { setupShop } from "../auth/testkit";
import { APP_KEY_PREFIXES, deleteAllMyData, isAppKey, type KeyValueStore } from "./deleteAll";

const NOW = Date.parse("2026-11-29T10:00:00+05:30");

function memoryLs(initial: Record<string, string>): KeyValueStore & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return { data, keys: () => [...data.keys()], removeItem: (k) => void data.delete(k) };
}

const LS = { "lekhni.v1": "{}", "lekhni.draft": "namaste", "lekhni.voiceOut": "1" };

describe("delete all my data (K11 §3)", () => {
  it("removes this app's keys and wipes the databases", async () => {
    const s = await setupShop(NOW);
    const ls = memoryLs({ ...LS, "lekhni-sync": "x" });
    let wiped = false;
    const r = await deleteAllMyData(s.owner.actor, { confirmedByUser: true }, ls, async () => void (wiped = true));
    expect(wiped).toBe(true);
    expect(r.removedKeys.sort()).toEqual(["lekhni-sync", "lekhni.draft", "lekhni.v1", "lekhni.voiceOut"]);
    expect(ls.data.size).toBe(0);
  });

  it("leaves keys from other apps on the same origin alone", async () => {
    const s = await setupShop(NOW);
    const ls = memoryLs({ ...LS, "bolsewa.session": "keep", "theme": "dark" });
    await deleteAllMyData(s.owner.actor, { confirmedByUser: true }, ls, async () => {});
    expect([...ls.data.keys()].sort()).toEqual(["bolsewa.session", "theme"]);
  });

  it("refuses the counter role and changes nothing", async () => {
    const s = await setupShop(NOW);
    const ls = memoryLs(LS);
    await expect(deleteAllMyData(s.counter.actor, { confirmedByUser: true }, ls, async () => {})).rejects.toBeInstanceOf(AuthError);
    expect(ls.data.size).toBe(3);
  });

  it("refuses without a runtime confirmation", async () => {
    const s = await setupShop(NOW);
    const ls = memoryLs(LS);
    const bad = { confirmedByUser: false } as unknown as { confirmedByUser: true };
    await expect(deleteAllMyData(s.owner.actor, bad, ls, async () => {})).rejects.toThrow(/confirmation/);
    expect(ls.data.size).toBe(3);
  });

  it("keeps local keys if the database wipe fails, so the owner can retry", async () => {
    const s = await setupShop(NOW);
    const ls = memoryLs(LS);
    await expect(
      deleteAllMyData(s.owner.actor, { confirmedByUser: true }, ls, async () => { throw new Error("db locked"); }),
    ).rejects.toThrow("db locked");
    expect(ls.data.size).toBe(3);
  });

  it("app key prefixes match only this app", () => {
    expect(APP_KEY_PREFIXES).toEqual(["lekhni.", "lekhni-"]);
    expect(isAppKey("lekhni.v1")).toBe(true);
    expect(isAppKey("lekhni-sync")).toBe(true);
    expect(isAppKey("lekhnix")).toBe(false);
    expect(isAppKey("bolsewa.v1")).toBe(false);
  });
});
