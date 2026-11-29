// Test helpers for K10. Not used by the app. Ids and tokens come from one global counter, so they never collide.
import { addMember, emptyAuth, normalizePhone, requestCode, verifyCode } from "./auth";
import { FakeOtpProvider } from "./otp";
import { actorFor, type Actor } from "./writes";
import type { AuthCtx, AuthState, Role } from "./types";

let seq = 0;

export function makeCtx(nowMs: number, code = "123456"): AuthCtx {
  return { nowMs, newId: () => `id-${++seq}`, newToken: () => `tok-${++seq}`, newCode: () => code };
}

export const OWNER_PHONE = "9876543210";
export const COUNTER_PHONE = "9123456780";

export interface SignedIn {
  state: AuthState;
  token: string;
  shopId: string;
  memberId: string;
  role: Role;
}

/** Full OTP sign-in with the fake provider. Throws if the code is refused. */
export async function signIn(state: AuthState, phone: string, ctx: AuthCtx, provider: FakeOtpProvider): Promise<SignedIn> {
  const r = await requestCode(state, phone, ctx, provider);
  const code = provider.lastCodeFor(normalizePhone(phone)!);
  if (!code) throw new Error("fake provider has no code");
  const v = verifyCode(r.state, r.challengeId, code, ctx);
  if (!v.ok) throw new Error(`sign-in refused: ${v.error}`);
  return { state: v.state, token: v.token, shopId: v.shopId, memberId: v.memberId, role: v.role };
}

/** One shop: the owner signed in, plus a counter member who has signed in. */
export async function setupShop(nowMs: number, provider = new FakeOtpProvider()) {
  const ctx = makeCtx(nowMs);
  const owner = await signIn(emptyAuth(), OWNER_PHONE, ctx, provider);
  const withCounter = addMember(owner.state, owner.token, COUNTER_PHONE, "counter", ctx);
  const counter = await signIn(withCounter, COUNTER_PHONE, ctx, provider);
  return {
    ctx,
    provider,
    state: counter.state,
    owner: { token: owner.token, actor: actorFor(counter.state, owner.token, nowMs) as Actor },
    counter: { token: counter.token, actor: actorFor(counter.state, counter.token, nowMs) as Actor },
    shopId: owner.shopId,
  };
}
