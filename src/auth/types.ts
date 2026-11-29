// K10 §1, K11 §3. Auth shapes. Pure data: the functions in auth.ts take time, ids and codes as input.

export type Role = "owner" | "counter";

/** Indian mobile in E.164 form, e.g. "+919876543210". */
export type Phone = string;

export interface Member {
  id: string;
  shopId: string;
  phone: Phone;
  role: Role;
}

export interface Session {
  token: string;
  memberId: string;
  shopId: string;
  role: Role;
  createdAtMs: number;
  expiresAtMs: number;   // 30 days after creation (K10 §1)
  revoked: boolean;
}

export interface Challenge {
  id: string;
  phone: Phone;
  code: string;          // shortcut: held in memory for the fake provider only; a real flow hashes it
  expiresAtMs: number;   // 5 minutes after sending
  attemptsLeft: number;
}

export interface AuthState {
  members: Member[];
  sessions: Session[];
  challenges: Challenge[];
}

export interface AuthCtx {
  nowMs: number;
  newId: () => string;
  newToken: () => string;
  newCode: () => string;  // six digits, passed in so tests are deterministic
}

export type AuthErrorCode =
  | "bad_phone"
  | "unknown_challenge"
  | "challenge_expired"
  | "too_many_attempts"
  | "bad_code"
  | "not_signed_in"
  | "session_expired"
  | "forbidden"
  | "wrong_shop"
  | "duplicate_member"
  | "consent_required"
  | "invalid";

export class AuthError extends Error {
  constructor(message: string, readonly code: AuthErrorCode) {
    super(message);
    this.name = "AuthError";
  }
}

export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
export const CODE_MS = 5 * 60 * 1000;
export const CODE_ATTEMPTS = 3;
