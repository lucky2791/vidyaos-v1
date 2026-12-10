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
import { platformRole } from '../../core/platformroles.js';
import { resetCodeMail } from '../../jobs/mailtemplates.js';
import { getSetting, getSettings } from '../settings/settings.service.js';
import { and, asc, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { classes, guardians, otpCodes, plans, refreshTokens, roles, schools, sections, students, users } from '../../db/schema.js';

export const REFRESH_COOKIE = 'vos_rt';
const OTP_TTL_SECONDS = 300;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_PER_WINDOW = 3;
const OTP_WINDOW_MINUTES = 10;
/** Wrong codes allowed for one number or address in 24 hours, across all codes sent to it. */
const OTP_MAX_WRONG_PER_DAY = 15;
/** Compared against when there is no account, so the answer takes the same time. */
const NO_ACCOUNT_HASH = bcrypt.hashSync(randomBytes(24).toString('hex'), 10);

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

// ── One-time codes ──────────────────────────────────────────────────────────
// The phone column holds a mobile number, or "email:<address>" for an emailed code.
const recentCodes = (tx: Tx, key: string) =>
  orm(tx).$count(otpCodes, and(eq(otpCodes.phone, key), gt(otpCodes.createdAt, sql`now() - make_interval(mins => ${OTP_WINDOW_MINUTES})`)));
const storeCode = (tx: Tx, key: string, code: string) =>
  orm(tx).insert(otpCodes).values({ phone: key, codeHash: hashToken(code), expiresAt: sql`now() + make_interval(secs => ${OTP_TTL_SECONDS})` });
/** The newest unused code, locked so that two guesses are counted one after the other. */
const latestCode = async (tx: Tx, key: string) => (await orm(tx)
  .select({ id: otpCodes.id, codeHash: otpCodes.codeHash, attempts: otpCodes.attempts }).from(otpCodes)
  .where(and(eq(otpCodes.phone, key), isNull(otpCodes.consumedAt), gt(otpCodes.expiresAt, sql`now()`)))
  .orderBy(desc(otpCodes.createdAt)).limit(1).for('update'))[0];
const countWrongGuess = (tx: Tx, id: string) => orm(tx).update(otpCodes).set({ attempts: sql`${otpCodes.attempts} + 1` }).where(eq(otpCodes.id, id));
const consume = (tx: Tx, id: string) => orm(tx).update(otpCodes).set({ consumedAt: sql`now()` }).where(eq(otpCodes.id, id));
/** Guessing must stop even when the guesser keeps asking for new codes. Passwords still work. */
async function assertNotGuessing(tx: Tx, key: string) {
  const [r] = await orm(tx).select({ wrong: sql<number>`coalesce(sum(${otpCodes.attempts}), 0)::int` }).from(otpCodes)
    .where(and(eq(otpCodes.phone, key), gt(otpCodes.createdAt, sql`now() - interval '24 hours'`)));
  if (r!.wrong >= OTP_MAX_WRONG_PER_DAY) throw tooMany('Too many wrong codes today. Sign in with your password, or try again tomorrow.');
}
/** For a number with no account: counted like a real one (nobody receives it, and it matches nothing). */
const storeNothing = (tx: Tx, key: string) => storeCode(tx, key, randomBytes(12).toString('hex'));

const revokeAll = (tx: Tx, userId: string) =>
  orm(tx).update(refreshTokens).set({ revokedAt: sql`now()` }).where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
/** Changes the password and signs every device out. */
async function setPassword(tx: Tx, userId: string, password: string) {
  await orm(tx).update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, userId));
  await revokeAll(tx, userId);
}

/** Finds active accounts by email or phone across schools (one person may be in several). */
export function findAccounts(tx: Tx, identifier: string) {
  const id = identifier.trim();
  const byEmail = id.includes('@');
  return orm(tx).select({
    id: users.id, schoolId: users.schoolId, schoolName: sql<string | null>`${schools.name}`, name: users.name,
    roleName: sql<string | null>`${roles.name}`, passwordHash: users.passwordHash, status: users.status,
  }).from(users)
    .leftJoin(schools, eq(schools.id, users.schoolId))
    .leftJoin(roles, eq(roles.id, users.roleId))
    .where(and(
      byEmail ? sql`lower(${users.email}) = lower(${id})` : eq(users.phone, normalizePhone(id)),
      eq(users.status, 'active'),
      or(isNull(schools.id), eq(schools.status, 'active')),
    ))
    .orderBy(sql`${schools.name} nulls first`);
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
  if (!candidates.some((c) => c.passwordHash)) await bcrypt.compare(password, NO_ACCOUNT_HASH);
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
    await assertNotGuessing(tx, phone);
    if (await recentCodes(tx, phone) >= OTP_MAX_PER_WINDOW) throw tooMany(`Too many OTP requests. Try again in ${OTP_WINDOW_MINUTES} minutes.`);

    const accounts = await findAccounts(tx, phone);
    if (!accounts.length) { // do not reveal unknown numbers
      await storeNothing(tx, phone);
      return { sent: true as const, expiresIn: OTP_TTL_SECONDS };
    }

    const firstSchool = accounts.find((a) => a.schoolId)?.schoolId;
    const length = firstSchool ? Number(await getSetting(tx, firstSchool, 'auth.otp_length')) : 6;
    const code = String(randomInt(0, 10 ** length)).padStart(length, '0');
    await storeCode(tx, phone, code);
    await enqueue(tx, firstSchool ?? null, 'sms.otp', { phone, code });
    return { sent: true as const, expiresIn: OTP_TTL_SECONDS, ...(devEcho ? { devCode: code } : {}) };
  });
}

export async function verifyOtp(db: Db, phoneRaw: string, code: string, schoolId?: string): Promise<LoginResult> {
  const phone = normalizePhone(phoneRaw);
  const result = await db.system(async (tx) => {
    await assertNotGuessing(tx, phone);
    const otp = await latestCode(tx, phone);
    if (!otp) throw unauthorized('OTP expired. Please request a new one.');
    if (otp.attempts >= OTP_MAX_ATTEMPTS) throw tooMany('Too many wrong attempts. Please request a new OTP.');
    if (otp.codeHash !== hashToken(code.trim())) {
      // Count the failed attempt and commit it (throwing inside the transaction would undo it).
      await countWrongGuess(tx, otp.id);
      return null;
    }
    const candidates = await findAccounts(tx, phone);
    const result = pickProfile(candidates, schoolId);
    // Keep the OTP usable for the profile choice step, consume it once a profile is chosen.
    if (result.kind === 'ok') await consume(tx, otp.id);
    return result;
  });
  if (!result) throw unauthorized('Incorrect OTP.');
  return result;
}

/** Creates a refresh token row and returns the raw token (stored only as a hash). */
export async function createSession(db: Db, userId: string, userAgent: string | undefined) {
  return db.system(async (tx) => {
    const q = orm(tx);
    const [user] = await q.select({ schoolId: users.schoolId }).from(users).where(eq(users.id, userId));
    const days = user?.schoolId ? Number(await getSetting(tx, user.schoolId, 'auth.session_days')) : 30;
    const raw = randomBytes(32).toString('base64url');
    await q.insert(refreshTokens).values({ userId, tokenHash: hashToken(raw), userAgent: userAgent?.slice(0, 300) ?? null, expiresAt: sql`now() + make_interval(days => ${days})` });
    await q.update(users).set({ lastLoginAt: sql`now()` }).where(eq(users.id, userId));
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
    const q = orm(tx);
    const [row] = await q.select({ id: refreshTokens.id, userId: refreshTokens.userId, revokedAt: refreshTokens.revokedAt, expiresAt: refreshTokens.expiresAt })
      .from(refreshTokens).where(eq(refreshTokens.tokenHash, hashToken(raw))).for('update');
    if (!row) throw unauthorized();
    if (row.revokedAt) {
      // Commit the revocation first (throwing here would roll it back), then refuse.
      await revokeAll(tx, row.userId);
      return null;
    }
    if (new Date(row.expiresAt) < new Date()) throw unauthorized('Session expired. Please sign in again.');
    const next = randomBytes(32).toString('base64url');
    const [created] = await q.insert(refreshTokens)
      .values({ userId: row.userId, tokenHash: hashToken(next), userAgent: userAgent?.slice(0, 300) ?? null, expiresAt: row.expiresAt })
      .returning({ id: refreshTokens.id });
    await q.update(refreshTokens).set({ revokedAt: sql`now()`, replacedBy: created!.id }).where(eq(refreshTokens.id, row.id));
    const maxAgeSeconds = Math.max(60, Math.floor((new Date(row.expiresAt).getTime() - Date.now()) / 1000));
    return { userId: row.userId, token: next, maxAgeSeconds };
  });
  if (!result) throw unauthorized('Session ended for security reasons. Please sign in again.');
  return result;
}

export async function revokeSession(db: Db, raw: string) {
  await db.system((tx) => orm(tx).update(refreshTokens).set({ revokedAt: sql`now()` })
    .where(and(eq(refreshTokens.tokenHash, hashToken(raw)), isNull(refreshTokens.revokedAt))));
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
    const [u] = await orm(tx).select({
      schoolId: users.schoolId, email: users.email, phone: users.phone, isPlatformAdmin: users.isPlatformAdmin, totpEnabledAt: users.totpEnabledAt,
    }).from(users).where(eq(users.id, userId));
    if (!u || u.isPlatformAdmin || u.totpEnabledAt) throw forbidden('This account cannot be reset with a code. Ask another administrator to reset it.');
    await setPassword(tx, userId, next);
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
    await assertNotGuessing(tx, key);
    if (await recentCodes(tx, key) >= OTP_MAX_PER_WINDOW) throw tooMany(`Too many requests. Try again in ${OTP_WINDOW_MINUTES} minutes.`);
    const accounts = await findAccounts(tx, email.trim());
    if (!accounts.length) {
      await storeNothing(tx, key);
      return { sent: true as const, expiresIn: OTP_TTL_SECONDS };
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await storeCode(tx, key, code);
    // The school's name and colour only when the address belongs to a single school.
    const one = new Set(accounts.map((a) => a.schoolId)).size === 1 ? accounts[0]! : null;
    const school = accounts.find((a) => a.schoolId)?.schoolId ?? null;
    await enqueue(tx, school, 'mail.otp', { ...resetCodeMail({
      to: email.trim().toLowerCase(), code, minutes: OTP_TTL_SECONDS / 60,
      name: accounts.length === 1 ? accounts[0]!.name : null,
      school: one?.schoolName, color: one?.schoolId ? await getSetting(tx, one.schoolId, 'branding.primary_color') : null,
    }) });
    return { sent: true as const, expiresIn: OTP_TTL_SECONDS, ...(devEcho ? { devCode: code } : {}) };
  });
}

/** Like resetPasswordByOtp, with the code from the email. Same accounts are refused. */
export async function resetPasswordByEmail(db: Db, failures: FailedLogins, email: string, code: string, next: string, schoolId?: string): Promise<LoginResult> {
  const key = emailKey(email);
  const result = await db.system(async (tx) => {
    await assertNotGuessing(tx, key);
    const otp = await latestCode(tx, key);
    if (!otp) throw unauthorized('The code has expired. Please ask for a new one.');
    if (otp.attempts >= OTP_MAX_ATTEMPTS) throw tooMany('Too many wrong attempts. Please ask for a new code.');
    if (otp.codeHash !== hashToken(code.trim())) {
      await countWrongGuess(tx, otp.id);
      return null;
    }
    const picked = pickProfile(await findAccounts(tx, email.trim()), schoolId);
    if (picked.kind === 'ok') await consume(tx, otp.id);
    return picked;
  });
  if (!result) throw unauthorized('Incorrect code.');
  if (result.kind === 'ok') await setPasswordAfterCode(db, failures, result.userId, next);
  return result;
}

export async function changePassword(db: Db, userId: string, current: string, next: string) {
  await db.system(async (tx) => {
    const [u] = await orm(tx).select({ passwordHash: users.passwordHash, schoolId: users.schoolId }).from(users).where(eq(users.id, userId));
    if (u?.passwordHash && !(await bcrypt.compare(current, u.passwordHash))) throw badRequest('Current password is incorrect.');
    await setPassword(tx, userId, next);
    await audit(tx, null, { schoolId: u?.schoolId ?? null, userId, action: 'auth.password_changed', entity: 'user', entityId: userId });
  });
}

/** Profile returned by /auth/me — everything the apps need to render the right shell. */
export async function loadMe(db: Db, userId: string, config: Config) {
  return db.system(async (tx) => {
    const q = orm(tx);
    const [u] = await q.select({
      id: users.id, name: users.name, email: users.email, phone: users.phone, designation: users.designation, schoolId: users.schoolId,
      isPlatformAdmin: users.isPlatformAdmin, platformRole: users.platformRole, lastLoginAt: users.lastLoginAt, totpEnabledAt: users.totpEnabledAt,
      roleKey: roles.key, roleName: sql<string | null>`${roles.name}`, permissions: sql<string[]>`coalesce(${roles.permissions}, '{}')`,
      schoolName: sql<string | null>`${schools.name}`, schoolCode: schools.code, schoolCity: schools.city, schoolBoard: schools.board,
      schoolAddress: schools.address, schoolPhone: schools.phone, schoolEmail: schools.email, subdomain: schools.subdomain, paidUntil: schools.paidUntil,
      excludedModules: plans.excludedModules, disabledModules: schools.disabledModules,
    }).from(users)
      .leftJoin(roles, eq(roles.id, users.roleId))
      .leftJoin(schools, eq(schools.id, users.schoolId))
      .leftJoin(plans, eq(plans.key, schools.plan))
      .where(eq(users.id, userId));
    if (!u) throw unauthorized();
    const settings = u.schoolId
      ? await getSettings(tx, u.schoolId, ['branding.primary_color', 'school.timezone', 'payments.online_enabled', 'payments.gateway', 'notifications.push_enabled'])
      : null;
    // The apps show "Pay" only when a payment can really be taken.
    let paymentSetupPending = false;
    if (settings) {
      const wanted = settings['payments.online_enabled'];
      const ready = await onlinePaymentReady(tx, config, u.schoolId!, settings['payments.gateway']);
      paymentSetupPending = wanted && !ready && settings['payments.gateway'] !== 'mock';
      settings['payments.online_enabled'] = wanted && ready;
    }
    const children = u.roleKey === 'parent'
      ? await q.select({
          id: students.id, firstName: students.firstName, lastName: students.lastName, admissionNo: students.admissionNo, gender: students.gender,
          className: classes.name, sectionName: sections.name, relation: guardians.relation,
        }).from(guardians)
          .innerJoin(students, eq(students.id, guardians.studentId))
          .innerJoin(classes, eq(classes.id, students.classId))
          .innerJoin(sections, eq(sections.id, students.sectionId))
          .where(and(eq(guardians.userId, userId), eq(students.status, 'active')))
          .orderBy(asc(students.firstName))
      : [];
    const heads = u.roleKey === 'teacher' || u.roleKey === 'principal' || u.roleKey === 'school_admin'
      ? await q.select({ id: sections.id, name: sections.name, className: classes.name, classId: classes.id })
          .from(sections).innerJoin(classes, eq(classes.id, sections.classId))
          .where(eq(sections.classTeacherId, userId)).orderBy(asc(classes.grade), asc(sections.name))
      : [];
    return {
      user: { id: u.id, name: u.name, email: u.email, phone: u.phone, designation: u.designation, lastLoginAt: u.lastLoginAt, twoStep: !!u.totpEnabledAt },
      role: u.isPlatformAdmin ? { key: 'platform_admin', name: platformRole(u.platformRole).name } : { key: u.roleKey, name: u.roleName },
      permissions: u.isPlatformAdmin ? ['platform.manage', ...platformRole(u.platformRole).areas.map((a) => `platform.${a}`)] : u.permissions,
      paymentSetupPending,
      excludedModules: [...new Set([...(u.excludedModules ?? []), ...(u.disabledModules ?? [])])] as string[],
      subscription: u.schoolId ? subscriptionState(u.paidUntil, todayIn('Asia/Kolkata'), config.SUBSCRIPTION_GRACE_DAYS) : null,
      school: u.schoolId ? { id: u.schoolId, name: u.schoolName, code: u.schoolCode, city: u.schoolCity, board: u.schoolBoard, address: u.schoolAddress, phone: u.schoolPhone, email: u.schoolEmail, subdomain: u.subdomain } : null,
      settings,
      children,
      sections: heads,
    };
  });
}
