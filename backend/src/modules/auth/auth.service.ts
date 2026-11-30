import bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { Db, Tx } from '../../core/db.js';
import type { Config } from '../../config.js';
import type { FailedLogins } from '../../core/attempts.js';
import { onlinePaymentReady } from '../fees/schoolgateway.js';
import { subscriptionState } from '../../core/subscription.js';
import { todayIn } from '../../core/util.js';
import { badRequest, forbidden, tooMany, unauthorized } from '../../core/errors.js';
import { audit, enqueue } from '../../core/util.js';
import { getSetting, getSettings } from '../settings/settings.service.js';

export const REFRESH_COOKIE = 'vos_rt';
const OTP_TTL_SECONDS = 300;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_PER_WINDOW = 3;
const OTP_WINDOW_MINUTES = 10;

export const hashToken = (t: string) => createHash('sha256').update(t).digest('hex');
export const hashPassword = (p: string) => bcrypt.hash(p, 10);

export interface LoginCandidate {
  id: string;
  schoolId: string | null;
  schoolName: string | null;
  name: string;
  roleName: string | null;
  passwordHash: string | null;
  status: string;
}

/** Finds active accounts by email or phone across schools (one person may be in several). */
export function findAccounts(tx: Tx, identifier: string) {
  const id = identifier.trim();
  const byEmail = id.includes('@');
  return tx<LoginCandidate[]>`
    select u.id, u.school_id, s.name as school_name, u.name, r.name as role_name, u.password_hash, u.status
    from users u
    left join schools s on s.id = u.school_id
    left join roles r on r.id = u.role_id
    where ${byEmail ? tx`lower(u.email) = lower(${id})` : tx`u.phone = ${normalizePhone(id)}`}
      and u.status = 'active' and (s.id is null or s.status = 'active')
    order by s.name nulls first`;
}

/** Keeps the last 10 digits of an Indian mobile number, with +91 prefix. */
export function normalizePhone(p: string): string {
  const digits = p.replace(/\D/g, '');
  return digits.length >= 10 ? `+91${digits.slice(-10)}` : p.trim();
}

export type LoginResult =
  | { kind: 'ok'; userId: string }
  | { kind: 'choose'; profiles: { userId: string; schoolId: string | null; schoolName: string | null; role: string | null; name: string }[] };

function pickProfile(candidates: LoginCandidate[], schoolId?: string): LoginResult {
  if (schoolId) {
    const match = candidates.find((c) => c.schoolId === schoolId);
    if (!match) throw unauthorized('No account for this school.');
    return { kind: 'ok', userId: match.id };
  }
  if (candidates.length === 1) return { kind: 'ok', userId: candidates[0].id };
  return {
    kind: 'choose',
    profiles: candidates.map((c) => ({ userId: c.id, schoolId: c.schoolId, schoolName: c.schoolName, role: c.roleName, name: c.name })),
  };
}

export async function passwordLogin(db: Db, failures: FailedLogins, identifier: string, password: string, schoolId?: string): Promise<LoginResult> {
  const account = identifier.includes('@') ? identifier.trim().toLowerCase() : normalizePhone(identifier);
  failures.check(account);
  const candidates = await db.system((tx) => findAccounts(tx, identifier));
  const valid: LoginCandidate[] = [];
  for (const c of candidates) {
    if (c.passwordHash && (await bcrypt.compare(password, c.passwordHash))) valid.push(c);
  }
  if (!valid.length) {
    failures.fail(account);
    // Same message whether the account exists or not.
    throw unauthorized('Email/phone or password is incorrect.');
  }
  failures.succeed(account);
  return pickProfile(valid, schoolId);
}

export async function requestOtp(db: Db, phoneRaw: string, devEcho: boolean): Promise<{ sent: true; devCode?: string; expiresIn: number }> {
  const phone = normalizePhone(phoneRaw);
  return db.system(async (tx) => {
    const [{ count }] = await tx<{ count: number }[]>`
      select count(*)::int as count from otp_codes
      where phone = ${phone} and created_at > now() - make_interval(mins => ${OTP_WINDOW_MINUTES})`;
    if (count >= OTP_MAX_PER_WINDOW) throw tooMany(`Too many OTP requests. Try again in ${OTP_WINDOW_MINUTES} minutes.`);

    const accounts = await findAccounts(tx, phone);
    if (!accounts.length) return { sent: true as const, expiresIn: OTP_TTL_SECONDS }; // do not reveal unknown numbers

    const firstSchool = accounts.find((a) => a.schoolId)?.schoolId;
    const length = firstSchool ? Number(await getSetting(tx, firstSchool, 'auth.otp_length')) : 6;
    const code = String(randomInt(0, 10 ** length)).padStart(length, '0');
    await tx`insert into otp_codes (phone, code_hash, expires_at)
             values (${phone}, ${hashToken(code)}, now() + make_interval(secs => ${OTP_TTL_SECONDS}))`;
    await enqueue(tx, firstSchool ?? null, 'sms.otp', { phone, code });
    return { sent: true as const, expiresIn: OTP_TTL_SECONDS, ...(devEcho ? { devCode: code } : {}) };
  });
}

export async function verifyOtp(db: Db, phoneRaw: string, code: string, schoolId?: string): Promise<LoginResult> {
  const phone = normalizePhone(phoneRaw);
  const result = await db.system(async (tx) => {
    const [otp] = await tx<{ id: string; codeHash: string; attempts: number }[]>`
      select id, code_hash, attempts from otp_codes
      where phone = ${phone} and consumed_at is null and expires_at > now()
      order by created_at desc limit 1 for update`;
    if (!otp) throw unauthorized('OTP expired. Please request a new one.');
    if (otp.attempts >= OTP_MAX_ATTEMPTS) throw tooMany('Too many wrong attempts. Please request a new OTP.');
    if (otp.codeHash !== hashToken(code.trim())) {
      // Count the failed attempt and commit it (throwing inside the transaction would undo it).
      await tx`update otp_codes set attempts = attempts + 1 where id = ${otp.id}`;
      return null;
    }
    const candidates = await findAccounts(tx, phone);
    const result = pickProfile(candidates, schoolId);
    // Keep the OTP usable for the profile choice step, consume it once a profile is chosen.
    if (result.kind === 'ok') await tx`update otp_codes set consumed_at = now() where id = ${otp.id}`;
    return result;
  });
  if (!result) throw unauthorized('Incorrect OTP.');
  return result;
}

/** Creates a refresh token row and returns the raw token (stored only as a hash). */
export async function createSession(db: Db, userId: string, userAgent: string | undefined) {
  return db.system(async (tx) => {
    const [user] = await tx<{ schoolId: string | null }[]>`select school_id from users where id = ${userId}`;
    const days = user?.schoolId ? Number(await getSetting(tx, user.schoolId, 'auth.session_days')) : 30;
    const raw = randomBytes(32).toString('base64url');
    await tx`insert into refresh_tokens (user_id, token_hash, user_agent, expires_at)
             values (${userId}, ${hashToken(raw)}, ${userAgent?.slice(0, 300) ?? null}, now() + make_interval(days => ${days}))`;
    await tx`update users set last_login_at = now() where id = ${userId}`;
    await audit(tx, null, { schoolId: user?.schoolId ?? null, userId, action: 'auth.login', entity: 'user', entityId: userId });
    return { token: raw, maxAgeSeconds: days * 86400 };
  });
}

/**
 * Rotates a refresh token. If a token that was already rotated is presented again
 * (likely stolen), every session of that user is revoked.
 */
export async function rotateSession(db: Db, raw: string, userAgent: string | undefined) {
  const result = await db.system(async (tx) => {
    const [row] = await tx<{ id: string; userId: string; revokedAt: string | null; expiresAt: Date }[]>`
      select id, user_id, revoked_at, expires_at from refresh_tokens where token_hash = ${hashToken(raw)} for update`;
    if (!row) throw unauthorized();
    if (row.revokedAt) {
      // Commit the revocation first (throwing here would roll it back), then refuse.
      await tx`update refresh_tokens set revoked_at = now() where user_id = ${row.userId} and revoked_at is null`;
      return null;
    }
    if (new Date(row.expiresAt) < new Date()) throw unauthorized('Session expired. Please sign in again.');
    const next = randomBytes(32).toString('base64url');
    const [created] = await tx<{ id: string }[]>`
      insert into refresh_tokens (user_id, token_hash, user_agent, expires_at)
      values (${row.userId}, ${hashToken(next)}, ${userAgent?.slice(0, 300) ?? null}, ${row.expiresAt})
      returning id`;
    await tx`update refresh_tokens set revoked_at = now(), replaced_by = ${created.id} where id = ${row.id}`;
    const maxAgeSeconds = Math.max(60, Math.floor((new Date(row.expiresAt).getTime() - Date.now()) / 1000));
    return { userId: row.userId, token: next, maxAgeSeconds };
  });
  if (!result) throw unauthorized('Session ended for security reasons. Please sign in again.');
  return result;
}

export async function revokeSession(db: Db, raw: string) {
  await db.system((tx) => tx`update refresh_tokens set revoked_at = now() where token_hash = ${hashToken(raw)} and revoked_at is null`);
}

/**
 * A new password for someone who proves they hold the account's mobile number.
 * Not for platform administrators or accounts with two-step sign-in: for them a
 * text message must not be enough, so another administrator resets them.
 */
export async function resetPasswordByOtp(db: Db, failures: FailedLogins, phone: string, code: string, next: string, schoolId?: string): Promise<LoginResult> {
  const result = await verifyOtp(db, phone, code, schoolId);
  if (result.kind === 'ok') await setPasswordAfterCode(db, failures, result.userId, next);
  return result;
}

/** Sets the password of someone who proved a code. Refused for platform admins and two-step accounts. */
async function setPasswordAfterCode(db: Db, failures: FailedLogins, userId: string, next: string) {
  await db.system(async (tx) => {
    const [u] = await tx<{ schoolId: string | null; email: string | null; phone: string | null; isPlatformAdmin: boolean; totpEnabledAt: Date | null }[]>`
      select school_id, email, phone, is_platform_admin, totp_enabled_at from users where id = ${userId}`;
    if (!u || u.isPlatformAdmin || u.totpEnabledAt) throw forbidden('This account cannot be reset with a code. Ask another administrator to reset it.');
    await tx`update users set password_hash = ${await hashPassword(next)} where id = ${userId}`;
    await tx`update refresh_tokens set revoked_at = now() where user_id = ${userId} and revoked_at is null`;
    await audit(tx, null, { schoolId: u.schoolId, userId, action: 'auth.password_reset_otp', entity: 'user', entityId: userId });
    // A lock from wrong guesses is lifted: the owner has set a new password.
    if (u.phone) failures.succeed(u.phone);
    if (u.email) failures.succeed(u.email.toLowerCase());
  });
}

const emailKey = (email: string) => `email:${email.trim().toLowerCase()}`;

/** Sends a reset code to an email address. The answer is the same whether or not an account exists. */
export async function requestEmailCode(db: Db, email: string, devEcho: boolean): Promise<{ sent: true; devCode?: string; expiresIn: number }> {
  const key = emailKey(email);
  return db.system(async (tx) => {
    const [{ count }] = await tx<{ count: number }[]>`
      select count(*)::int as count from otp_codes where phone = ${key} and created_at > now() - make_interval(mins => ${OTP_WINDOW_MINUTES})`;
    if (count >= OTP_MAX_PER_WINDOW) throw tooMany(`Too many requests. Try again in ${OTP_WINDOW_MINUTES} minutes.`);
    const accounts = await findAccounts(tx, email.trim());
    if (!accounts.length) return { sent: true as const, expiresIn: OTP_TTL_SECONDS };
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await tx`insert into otp_codes (phone, code_hash, expires_at) values (${key}, ${hashToken(code)}, now() + make_interval(secs => ${OTP_TTL_SECONDS}))`;
    await enqueue(tx, accounts.find((a) => a.schoolId)?.schoolId ?? null, 'mail.otp', {
      to: email.trim().toLowerCase(), subject: `${code} is your VidyaOS password reset code`,
      text: `Your VidyaOS password reset code is ${code}. It is valid for 5 minutes.\n\nIf you did not ask for it, ignore this email: your password is unchanged.`,
    });
    return { sent: true as const, expiresIn: OTP_TTL_SECONDS, ...(devEcho ? { devCode: code } : {}) };
  });
}

/** Like resetPasswordByOtp, with the code from the email. Same accounts are refused. */
export async function resetPasswordByEmail(db: Db, failures: FailedLogins, email: string, code: string, next: string, schoolId?: string): Promise<LoginResult> {
  const key = emailKey(email);
  const result = await db.system(async (tx) => {
    const [otp] = await tx<{ id: string; codeHash: string; attempts: number }[]>`
      select id, code_hash, attempts from otp_codes where phone = ${key} and consumed_at is null and expires_at > now() order by created_at desc limit 1 for update`;
    if (!otp) throw unauthorized('The code has expired. Please ask for a new one.');
    if (otp.attempts >= OTP_MAX_ATTEMPTS) throw tooMany('Too many wrong attempts. Please ask for a new code.');
    if (otp.codeHash !== hashToken(code.trim())) {
      await tx`update otp_codes set attempts = attempts + 1 where id = ${otp.id}`;
      return null;
    }
    const picked = pickProfile(await findAccounts(tx, email.trim()), schoolId);
    if (picked.kind === 'ok') await tx`update otp_codes set consumed_at = now() where id = ${otp.id}`;
    return picked;
  });
  if (!result) throw unauthorized('Incorrect code.');
  if (result.kind === 'ok') await setPasswordAfterCode(db, failures, result.userId, next);
  return result;
}

export async function changePassword(db: Db, userId: string, current: string, next: string) {
  await db.system(async (tx) => {
    const [u] = await tx<{ passwordHash: string | null; schoolId: string | null }[]>`select password_hash, school_id from users where id = ${userId}`;
    if (u?.passwordHash && !(await bcrypt.compare(current, u.passwordHash))) throw badRequest('Current password is incorrect.');
    await tx`update users set password_hash = ${await hashPassword(next)} where id = ${userId}`;
    await tx`update refresh_tokens set revoked_at = now() where user_id = ${userId} and revoked_at is null`;
    await audit(tx, null, { schoolId: u?.schoolId ?? null, userId, action: 'auth.password_changed', entity: 'user', entityId: userId });
  });
}

/** Profile returned by /auth/me — everything the apps need to render the right shell. */
export async function loadMe(db: Db, userId: string, config: Config) {
  return db.system(async (tx) => {
    const [u] = await tx<any[]>`
      select u.id, u.name, u.email, u.phone, u.designation, u.school_id, u.is_platform_admin, u.last_login_at, u.totp_enabled_at,
             r.key as role_key, r.name as role_name, coalesce(r.permissions, '{}') as permissions,
             s.name as school_name, s.code as school_code, s.city as school_city, s.board as school_board, s.address as school_address, s.phone as school_phone, s.email as school_email, s.subdomain, s.paid_until,
             p.excluded_modules
      from users u left join roles r on r.id = u.role_id left join schools s on s.id = u.school_id left join plans p on p.key = s.plan
      where u.id = ${userId}`;
    if (!u) throw unauthorized();
    const settings = u.schoolId
      ? await getSettings(tx, u.schoolId, ['branding.primary_color', 'school.timezone', 'payments.online_enabled', 'payments.gateway', 'notifications.push_enabled'])
      : null;
    // The apps show "Pay" only when a payment can really be taken.
    let paymentSetupPending = false;
    if (settings) {
      const wanted = settings['payments.online_enabled'];
      const ready = await onlinePaymentReady(tx, config, u.schoolId, settings['payments.gateway']);
      paymentSetupPending = wanted && !ready && settings['payments.gateway'] === 'razorpay';
      settings['payments.online_enabled'] = wanted && ready;
    }
    const children = u.roleKey === 'parent'
      ? await tx<any[]>`
          select st.id, st.first_name, st.last_name, st.admission_no, st.gender, c.name as class_name, se.name as section_name, g.relation
          from guardians g join students st on st.id = g.student_id
          join classes c on c.id = st.class_id join sections se on se.id = st.section_id
          where g.user_id = ${userId} and st.status = 'active' order by st.first_name`
      : [];
    const sections = u.roleKey === 'teacher' || u.roleKey === 'principal' || u.roleKey === 'school_admin'
      ? await tx<any[]>`
          select se.id, se.name, c.name as class_name, c.id as class_id from sections se join classes c on c.id = se.class_id
          where se.class_teacher_id = ${userId} order by c.grade, se.name`
      : [];
    return {
      user: { id: u.id, name: u.name, email: u.email, phone: u.phone, designation: u.designation, lastLoginAt: u.lastLoginAt, twoStep: !!u.totpEnabledAt },
      role: u.isPlatformAdmin ? { key: 'platform_admin', name: 'Platform Admin' } : { key: u.roleKey, name: u.roleName },
      permissions: u.isPlatformAdmin ? ['platform.manage'] : u.permissions,
      paymentSetupPending,
      excludedModules: (u.excludedModules ?? []) as string[],
      subscription: u.schoolId ? subscriptionState(u.paidUntil, todayIn('Asia/Kolkata'), config.SUBSCRIPTION_GRACE_DAYS) : null,
      school: u.schoolId ? { id: u.schoolId, name: u.schoolName, code: u.schoolCode, city: u.schoolCity, board: u.schoolBoard, address: u.schoolAddress, phone: u.schoolPhone, email: u.schoolEmail, subdomain: u.subdomain } : null,
      settings,
      children,
      sections,
    };
  });
}
