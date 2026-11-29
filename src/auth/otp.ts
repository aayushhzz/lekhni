// K10 §1. The OTP provider sits behind this interface. The build has no SMS provider chosen yet (HANDOFF),
// so the build uses `unconfiguredOtpProvider`, which refuses to send. Tests use `FakeOtpProvider`.
import type { Phone } from "./types";

export interface OtpProvider {
  /** Sends the code to the phone. Must throw if the code was not delivered. */
  sendCode(phone: Phone, code: string): Promise<void>;
}

/** Stub for the build: there is no provider, so nothing is sent. */
export const unconfiguredOtpProvider: OtpProvider = {
  async sendCode() {
    throw new Error("OTP provider not configured (no SMS provider chosen yet)");
  },
};

/** Fake for tests. Records what it "sent" so a test can read the code back. No network. */
export class FakeOtpProvider implements OtpProvider {
  readonly sent: { phone: Phone; code: string }[] = [];
  failNext = false;

  async sendCode(phone: Phone, code: string): Promise<void> {
    if (this.failNext) {
      this.failNext = false;
      throw new Error("fake provider failure");
    }
    this.sent.push({ phone, code });
  }

  lastCodeFor(phone: Phone): string | undefined {
    return [...this.sent].reverse().find((s) => s.phone === phone)?.code;
  }
}
