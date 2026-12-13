import { describe, expect, it } from "vitest";
import { addMember, emptyAuth, normalizePhone, requestCode, resolveSession, signOut, signOutAll, verifyCode } from "./auth";
import { FakeOtpProvider, unconfiguredOtpProvider } from "./otp";
import { AuthError, CODE_MS, SESSION_MS } from "./types";
import { COUNTER_PHONE, OWNER_PHONE, makeCtx, setupShop, signIn } from "./testkit";

const NOW = Date.parse("2026-11-29T10:00:00+05:30");

describe("phone numbers (K10 §1)", () => {
  it("accepts Indian mobiles with or without a prefix, rejects the rest", () => {
    expect(normalizePhone("98765 43210")).toBe("+919876543210");
    expect(normalizePhone("+91-9876543210")).toBe("+919876543210");
    expect(normalizePhone("09876543210")).toBe("+919876543210");
    expect(normalizePhone("5876543210")).toBeNull();   // starts with 5
    expect(normalizePhone("12345")).toBeNull();
  });
});

describe("OTP sign-in (K10 §1)", () => {
  it("a correct code signs in, creates the shop for a new owner, and the session works", async () => {
    const provider = new FakeOtpProvider();
    const ctx = makeCtx(NOW);
    const s = await signIn(emptyAuth(), OWNER_PHONE, ctx, provider);
    expect(s.role).toBe("owner");
    expect(provider.sent).toEqual([{ phone: "+919876543210", code: "123456" }]);
    expect(resolveSession(s.state, s.token, NOW).member.phone).toBe("+919876543210");
  });

  it("a wrong code uses an attempt; three wrong codes end the sign-in", async () => {
    const provider = new FakeOtpProvider();
    const ctx = makeCtx(NOW);
    const r = await requestCode(emptyAuth(), OWNER_PHONE, ctx, provider);
    let state = r.state;
    const first = verifyCode(state, r.challengeId, "000000", ctx);
    expect(first.ok).toBe(false);
    state = first.state;
    const second = verifyCode(state, r.challengeId, "000000", ctx);
    expect(second.ok).toBe(false);
    state = second.state;
    const third = verifyCode(state, r.challengeId, "000000", ctx);
    expect(third.ok === false && third.error).toBe("too_many_attempts");
    // Even the right code no longer works once the attempts are used up.
    expect(() => verifyCode(third.state, r.challengeId, "123456", ctx)).toThrow(AuthError);
  });

  it("an expired code is refused", async () => {
    const provider = new FakeOtpProvider();
    const r = await requestCode(emptyAuth(), OWNER_PHONE, makeCtx(NOW), provider);
    const late = makeCtx(NOW + CODE_MS);
    expect(() => verifyCode(r.state, r.challengeId, "123456", late)).toThrow(/code expired/);
  });

  it("a new code request replaces the older one for the same phone", async () => {
    const provider = new FakeOtpProvider();
    const a = await requestCode(emptyAuth(), OWNER_PHONE, makeCtx(NOW, "111111"), provider);
    const b = await requestCode(a.state, OWNER_PHONE, makeCtx(NOW, "222222"), provider);
    expect(() => verifyCode(b.state, a.challengeId, "111111", makeCtx(NOW))).toThrow(/no such code request/);
  });

  it("the build's provider refuses to send, so no challenge is stored", async () => {
    await expect(requestCode(emptyAuth(), OWNER_PHONE, makeCtx(NOW), unconfiguredOtpProvider)).rejects.toThrow(/not configured/);
  });

  it("a provider failure stores no challenge", async () => {
    const provider = new FakeOtpProvider();
    provider.failNext = true;
    await expect(requestCode(emptyAuth(), OWNER_PHONE, makeCtx(NOW), provider)).rejects.toThrow(/fake provider failure/);
  });
});

describe("sessions (K10 §1)", () => {
  it("lasts 30 days: valid just before, expired at 30 days", async () => {
    const s = await setupShop(NOW);
    const justBefore = NOW + SESSION_MS - 1;
    expect(() => resolveSession(s.state, s.owner.token, justBefore)).not.toThrow();
    expect(() => resolveSession(s.state, s.owner.token, NOW + SESSION_MS)).toThrow(/session expired/);
  });

  it("'naya phone' signs out the member's old device; without it both devices stay in", async () => {
    const provider = new FakeOtpProvider();
    const first = await signIn(emptyAuth(), OWNER_PHONE, makeCtx(NOW), provider);
    const r1 = await requestCode(first.state, OWNER_PHONE, makeCtx(NOW), provider);
    const both = verifyCode(r1.state, r1.challengeId, "123456", makeCtx(NOW));
    if (!both.ok) throw new Error("sign-in refused");
    expect(resolveSession(both.state, first.token, NOW).member.phone).toBe("+919876543210");

    const r2 = await requestCode(both.state, OWNER_PHONE, makeCtx(NOW), provider);
    const takeOver = verifyCode(r2.state, r2.challengeId, "123456", makeCtx(NOW), true);
    if (!takeOver.ok) throw new Error("sign-in refused");
    expect(() => resolveSession(takeOver.state, first.token, NOW)).toThrow(/signed out/);
    expect(() => resolveSession(takeOver.state, both.token, NOW)).toThrow(/signed out/);
    expect(resolveSession(takeOver.state, takeOver.token, NOW).member.phone).toBe("+919876543210");
  });

  it("a signed-out device's token stops working", async () => {
    const s = await setupShop(NOW);
    const after = signOut(s.state, s.counter.token);
    expect(() => resolveSession(after, s.counter.token, NOW)).toThrow(/signed out/);
    expect(() => resolveSession(after, s.owner.token, NOW)).not.toThrow();
  });

  it("sign-out-all (owner) revokes every session in the shop, including the owner's own", async () => {
    const s = await setupShop(NOW);
    const after = signOutAll(s.state, s.owner.token, NOW);
    expect(() => resolveSession(after, s.owner.token, NOW)).toThrow(AuthError);
    expect(() => resolveSession(after, s.counter.token, NOW)).toThrow(AuthError);
  });

  it("sign-out-all by a counter is refused and changes nothing", async () => {
    const s = await setupShop(NOW);
    expect(() => signOutAll(s.state, s.counter.token, NOW)).toThrow(/only the owner/);
    expect(() => resolveSession(s.state, s.owner.token, NOW)).not.toThrow();
  });

  it("sign-out-all does not touch another shop's sessions", async () => {
    const a = await setupShop(NOW);
    const provider = new FakeOtpProvider();
    const other = await signIn(a.state, "9000000001", makeCtx(NOW), provider);
    const after = signOutAll(other.state, other.token, NOW);
    expect(() => resolveSession(after, other.token, NOW)).toThrow(AuthError);
    expect(() => resolveSession(after, a.owner.token, NOW)).not.toThrow(); // the other shop's owner does not affect this one
  });
});

describe("family members (K10 §1)", () => {
  it("only the owner can add a member, and the phone must be new", async () => {
    const s = await setupShop(NOW);
    expect(() => addMember(s.state, s.counter.token, "9000000002", "counter", makeCtx(NOW))).toThrow(/only the owner/);
    expect(() => addMember(s.state, s.owner.token, COUNTER_PHONE, "counter", makeCtx(NOW))).toThrow(/already in the shop/);
  });
});
