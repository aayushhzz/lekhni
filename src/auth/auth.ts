// K10 §1. Sign-in with OTP, sessions and members. Pure over AuthState: each function returns a new state.
// The OTP is sent by an OtpProvider (otp.ts); this file only checks the code and the session rules.
import type { OtpProvider } from "./otp";
import {
  AuthError, CODE_ATTEMPTS, CODE_MS, SESSION_MS,
  type AuthCtx, type AuthState, type Member, type Phone, type Role, type Session,
} from "./types";

export const emptyAuth = (): AuthState => ({ members: [], sessions: [], challenges: [] });

/** Indian mobile: 10 digits starting 6–9, with an optional +91, 91 or 0 prefix. Returns "+91XXXXXXXXXX" or null. */
export function normalizePhone(raw: string): Phone | null {
  const digits = raw.replace(/[\s()-]/g, "");
  const m = /^(?:\+?91|0)?([6-9]\d{9})$/.exec(digits);
  return m ? `+91${m[1]}` : null;
}

/** Step 1 of sign-in: sends a code and returns the challenge id. */
export async function requestCode(
  state: AuthState, rawPhone: string, ctx: AuthCtx, provider: OtpProvider,
): Promise<{ state: AuthState; challengeId: string }> {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new AuthError("phone is not a valid Indian mobile number", "bad_phone");
  const code = ctx.newCode();
  if (!/^\d{6}$/.test(code)) throw new AuthError("code must be six digits", "invalid");
  await provider.sendCode(phone, code);   // throws if not delivered: no challenge is stored
  const id = ctx.newId();
  const challenge = { id, phone, code, expiresAtMs: ctx.nowMs + CODE_MS, attemptsLeft: CODE_ATTEMPTS };
  // Older challenges for the same phone are dropped, so only the latest code works.
  const challenges = [...state.challenges.filter((c) => c.phone !== phone), challenge];
  return { state: { ...state, challenges }, challengeId: id };
}

/**
 * Step 2 of sign-in. A correct code signs in: the member's own shop, or a new shop with this phone as owner
 * (K10 §2 step 1). A wrong code uses up an attempt; three wrong codes end the challenge.
 */
export function verifyCode(
  state: AuthState, challengeId: string, code: string, ctx: AuthCtx, takeOverDevice = false,
): VerifyResult {
  const c = state.challenges.find((x) => x.id === challengeId);
  if (!c) throw new AuthError("no such code request", "unknown_challenge");
  if (ctx.nowMs >= c.expiresAtMs) throw new AuthError("code expired", "challenge_expired");
  if (c.attemptsLeft <= 0) throw new AuthError("too many wrong codes", "too_many_attempts");

  if (code !== c.code) {
    // The attempt is recorded in the returned state; the caller must store it.
    const left = c.attemptsLeft - 1;
    const challenges = state.challenges.map((x) => (x.id === c.id ? { ...x, attemptsLeft: left } : x));
    return { ok: false, state: { ...state, challenges }, error: left > 0 ? "bad_code" : "too_many_attempts" };
  }

  // Code used: the challenge is spent.
  let s: AuthState = { ...state, challenges: state.challenges.filter((x) => x.id !== c.id) };
  let member = s.members.find((m) => m.phone === c.phone);
  let created = false;
  if (!member) {
    member = { id: ctx.newId(), shopId: ctx.newId(), phone: c.phone, role: "owner" };
    s = { ...s, members: [...s.members, member] };
    created = true;
  }
  const token = ctx.newToken();
  const session: Session = {
    token, memberId: member.id, shopId: member.shopId, role: member.role,
    createdAtMs: ctx.nowMs, expiresAtMs: ctx.nowMs + SESSION_MS, revoked: false,
  };
  // "Naya phone" (K10 §3): the old devices of this member are signed out; the new one stays.
  const sessions = takeOverDevice && !created
    ? s.sessions.map((x) => (x.memberId === member.id ? { ...x, revoked: true } : x))
    : s.sessions;
  s = { ...s, sessions: [...sessions, session] };
  return { ok: true, state: s, token, memberId: member.id, shopId: member.shopId, role: member.role, created };
}

export type VerifyResult =
  | { ok: true; state: AuthState; token: string; memberId: string; shopId: string; role: Role; created: boolean }
  | { ok: false; state: AuthState; error: "bad_code" | "too_many_attempts" };

/** The member behind a token. Throws if the token is unknown, revoked or past its 30 days (K10 §1). */
export function resolveSession(state: AuthState, token: string, nowMs: number): { member: Member; session: Session } {
  const session = state.sessions.find((s) => s.token === token);
  if (!session) throw new AuthError("not signed in", "not_signed_in");
  if (session.revoked) throw new AuthError("signed out", "not_signed_in");
  if (nowMs >= session.expiresAtMs) throw new AuthError("session expired, sign in again", "session_expired");
  const member = state.members.find((m) => m.id === session.memberId);
  if (!member) throw new AuthError("not signed in", "not_signed_in");
  return { member, session };
}

/** Signs out this device only. */
export function signOut(state: AuthState, token: string): AuthState {
  return { ...state, sessions: state.sessions.map((s) => (s.token === token ? { ...s, revoked: true } : s)) };
}

/** Owner only (K10 §1): revokes every session of the shop, including the one asking. */
export function signOutAll(state: AuthState, token: string, nowMs: number): AuthState {
  const { member } = resolveSession(state, token, nowMs);
  if (member.role !== "owner") throw new AuthError("only the owner can sign out all devices", "forbidden");
  return {
    ...state,
    sessions: state.sessions.map((s) => (s.shopId === member.shopId ? { ...s, revoked: true } : s)),
  };
}

/** Owner only: adds a family member with their own phone and a role (K10 §1). */
export function addMember(
  state: AuthState, token: string, rawPhone: string, role: Role, ctx: AuthCtx,
): AuthState {
  const { member: actor } = resolveSession(state, token, ctx.nowMs);
  if (actor.role !== "owner") throw new AuthError("only the owner can add family members", "forbidden");
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new AuthError("phone is not a valid Indian mobile number", "bad_phone");
  if (state.members.some((m) => m.shopId === actor.shopId && m.phone === phone)) {
    throw new AuthError("this phone is already in the shop", "duplicate_member");
  }
  return { ...state, members: [...state.members, { id: ctx.newId(), shopId: actor.shopId, phone, role }] };
}
