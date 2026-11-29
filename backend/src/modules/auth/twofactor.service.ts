import bcrypt from 'bcryptjs';
import type { Config } from '../../config.js';
import type { Db } from '../../core/db.js';
import { badRequest, conflict, unauthorized } from '../../core/errors.js';
import type { FailedLogins } from '../../core/attempts.js';
import { matchStep, newSecret, otpauthUri } from '../../core/totp.js';
import { audit } from '../../core/util.js';
import { decrypt, encrypt } from '../integrations/integrations.service.js';

interface Row { schoolId: string | null; passwordHash: string | null; email: string | null; phone: string | null; totpSecret: string | null; totpEnabledAt: Date | null; totpLastStep: number | null }

const read = (db: Db, userId: string) => db.system(async (tx) => {
  const [u] = await tx<Row[]>`select school_id, password_hash, email, phone, totp_secret, totp_enabled_at, totp_last_step from users where id = ${userId} and status = 'active'`;
  if (!u) throw unauthorized();
  return u;
});

export const hasTwoFactor = async (db: Db, userId: string) => !!(await read(db, userId)).totpEnabledAt;

/** Checks a code and uses it up. Wrong codes count towards a temporary lock. */
async function useCode(db: Db, config: Config, failures: FailedLogins, userId: string, u: Row, code: string) {
  const key = `2fa:${userId}`;
  failures.check(key);
  const secret = u.totpSecret ? decrypt(config, u.totpSecret) : null;
  if (!secret) throw badRequest('Two-step sign-in is not set up. Ask an administrator to reset your password.');
  const step = matchStep(secret, code, u.totpLastStep);
  // The condition on totp_last_step stops the same code being used twice at the same moment.
  const used = step === null ? [] : await db.system((tx) => tx`
    update users set totp_last_step = ${step} where id = ${userId} and (totp_last_step is null or totp_last_step < ${step}) returning id`);
  if (!used.length) {
    failures.fail(key);
    throw unauthorized('That code is not correct. Use the newest code in your authenticator app.');
  }
  failures.succeed(key);
}

export async function checkSecondStep(db: Db, config: Config, failures: FailedLogins, userId: string, code: string) {
  const u = await read(db, userId);
  if (!u.totpEnabledAt) throw unauthorized();
  await useCode(db, config, failures, userId, u, code);
}

/** A new secret, not yet active until a code from it is confirmed. */
export async function startSetup(db: Db, config: Config, userId: string, password: string) {
  const u = await read(db, userId);
  if (u.totpEnabledAt) throw conflict('Two-step sign-in is already on.');
  if (!u.passwordHash || !(await bcrypt.compare(password, u.passwordHash))) throw badRequest('Password is incorrect.');
  const secret = newSecret();
  await db.system((tx) => tx`update users set totp_secret = ${encrypt(config, secret)}, totp_last_step = null where id = ${userId}`);
  return { secret, uri: otpauthUri(secret, u.email ?? u.phone ?? 'account') };
}

export async function setTwoFactor(db: Db, config: Config, failures: FailedLogins, userId: string, code: string, on: boolean, keepTokenHash: string | null) {
  const u = await read(db, userId);
  if (on === !!u.totpEnabledAt) throw conflict(on ? 'Two-step sign-in is already on.' : 'Two-step sign-in is already off.');
  await useCode(db, config, failures, userId, u, code);
  await db.system(async (tx) => {
    if (on) {
      await tx`update users set totp_enabled_at = now() where id = ${userId}`;
      // Other devices signed in with the password alone are signed out.
      await tx`update refresh_tokens set revoked_at = now() where user_id = ${userId} and revoked_at is null and token_hash <> ${keepTokenHash ?? ''}`;
    } else {
      await tx`update users set totp_enabled_at = null, totp_secret = null, totp_last_step = null where id = ${userId}`;
    }
    await audit(tx, null, { schoolId: u.schoolId, userId, action: on ? 'auth.two_step_on' : 'auth.two_step_off', entity: 'user', entityId: userId });
  });
}
