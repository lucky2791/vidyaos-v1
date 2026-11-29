import { tooMany } from './errors.js';

/**
 * Counts wrong passwords per account, whatever address they come from. Kept in
 * memory: with several API servers each one counts on its own.
 */
export class FailedLogins {
  private seen = new Map<string, { count: number; until: number }>();

  constructor(private readonly max = 10, private readonly windowMs = 15 * 60_000) {}

  check(key: string) {
    const e = this.seen.get(key);
    if (!e) return;
    if (e.until < Date.now()) this.seen.delete(key);
    else if (e.count >= this.max) throw tooMany('Too many wrong passwords for this account. Try again in 15 minutes, or sign in with an OTP.');
  }

  fail(key: string) {
    if (this.seen.size > 10_000) for (const [k, v] of this.seen) if (v.until < Date.now()) this.seen.delete(k);
    const e = this.seen.get(key);
    if (e && e.until >= Date.now()) e.count++;
    else this.seen.set(key, { count: 1, until: Date.now() + this.windowMs });
  }

  succeed(key: string) {
    this.seen.delete(key);
  }
}
