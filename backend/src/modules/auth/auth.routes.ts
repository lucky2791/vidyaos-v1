import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { forbidden, unauthorized } from '../../core/errors.js';
import { FailedLogins } from '../../core/attempts.js';
import { authOf } from '../../core/context.js';
import {
  REFRESH_COOKIE, changePassword, createSession, loadMe, passwordLogin, requestOtp, revokeSession, rotateSession,
  verifyOtp, hashToken, resetPasswordByOtp, requestEmailCode, resetPasswordByEmail, type LoginResult,
} from './auth.service.js';
import { schoolByHost } from '../schools/subdomain.js';
import { checkSecondStep, hasTwoFactor, setTwoFactor, startSetup } from './twofactor.service.js';
import { newPassword } from '../../core/util.js';

const profile = z.object({
  userId: z.string(), schoolId: z.string().nullable(), schoolName: z.string().nullable(), role: z.string().nullable(), name: z.string(),
});
const loginResponse = z.union([
  z.object({ accessToken: z.string(), tokenType: z.literal('Bearer') }),
  z.object({ needsProfile: z.literal(true), profiles: z.array(profile) }),
  z.object({ needsCode: z.literal(true), codeToken: z.string() }),
]);

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;
  const secure = config.NODE_ENV === 'production';
  const tags = ['Auth'];
  /** On a school's own address, sign-in picks the account of that school. */
  const schoolFor = async (req: FastifyRequest, asked?: string) => asked ?? (await schoolByHost(db, config, req.headers.host))?.id;
  const failures = new FailedLogins();
  const strict = { rateLimit: { max: config.NODE_ENV === 'test' ? 10_000 : config.AUTH_RATE_LIMIT_PER_MIN, timeWindow: '1 minute' } };

  const setCookie = (reply: FastifyReply, token: string, maxAge: number) =>
    reply.setCookie(REFRESH_COOKIE, token, { httpOnly: true, secure, sameSite: 'lax', path: '/api/auth', maxAge });

  async function finish(req: FastifyRequest, reply: FastifyReply, result: LoginResult) {
    if (result.kind === 'choose') return { needsProfile: true as const, profiles: result.profiles };
    // With two-step sign-in the first step only earns a short-lived ticket for the second.
    if (await hasTwoFactor(db, result.userId)) {
      return { needsCode: true as const, codeToken: app.jwt.sign({ purpose: 'two-step', uid: result.userId } as any, { expiresIn: '5m' }) };
    }
    return signIn(req, reply, result.userId);
  }

  async function signIn(req: FastifyRequest, reply: FastifyReply, userId: string) {
    const session = await createSession(db, userId, req.headers['user-agent']);
    setCookie(reply, session.token, session.maxAgeSeconds);
    return { accessToken: app.jwt.sign({ sub: userId }), tokenType: 'Bearer' as const };
  }

  const sixDigits = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code');
  const ok = z.object({ ok: z.boolean() });
  const current = (req: FastifyRequest) => (req.cookies[REFRESH_COOKIE] ? hashToken(req.cookies[REFRESH_COOKIE]!) : null);

  app.post('/auth/two-step', {
    config: strict,
    schema: { tags, security: [], summary: 'Second step: the code from the authenticator app', body: z.object({ codeToken: z.string().max(600), code: sixDigits }), response: { 200: loginResponse } },
  }, async (req, reply) => {
    let ticket: { purpose?: string; uid?: string };
    try { ticket = app.jwt.verify(req.body.codeToken); } catch { throw unauthorized('That took too long. Sign in again.'); }
    if (ticket.purpose !== 'two-step' || !ticket.uid) throw unauthorized();
    await checkSecondStep(db, config, failures, ticket.uid, req.body.code);
    return signIn(req, reply, ticket.uid);
  });

  app.post('/auth/two-step/setup', {
    onRequest: [app.authenticate], config: strict,
    schema: { tags, summary: 'Start two-step sign-in: returns the secret for the authenticator app', body: z.object({ password: z.string().min(1).max(200) }), response: { 200: z.object({ secret: z.string(), uri: z.string() }) } },
  }, async (req) => {
    if (authOf(req).isParent) throw forbidden('Two-step sign-in is for staff accounts.');
    return startSetup(db, config, authOf(req).userId, req.body.password);
  });

  for (const [path, on, summary] of [['enable', true, 'Switch two-step sign-in on with a first code'], ['disable', false, 'Switch two-step sign-in off']] as const) {
    app.post(`/auth/two-step/${path}`, { onRequest: [app.authenticate], config: strict, schema: { tags, summary, body: z.object({ code: sixDigits }), response: { 200: ok } } },
      async (req) => {
        await setTwoFactor(db, config, failures, authOf(req).userId, req.body.code, on, current(req));
        return { ok: true };
      });
  }

  const email = z.string().trim().email().max(120);
  app.post('/auth/password/email-code', {
    config: strict,
    schema: { tags, security: [], summary: 'Forgot password: send a reset code to the account\'s email', body: z.object({ email }), response: { 200: z.object({ sent: z.literal(true), expiresIn: z.number(), devCode: z.string().optional() }) } },
  }, async (req) => requestEmailCode(db, req.body.email, config.OTP_DEV_ECHO));

  app.post('/auth/password/reset-email', {
    config: strict,
    schema: { tags, security: [], summary: 'Set a new password with the emailed code', body: z.object({ email, code: z.string().regex(/^\d{6}$/), next: newPassword(), schoolId: z.string().uuid().optional() }), response: { 200: loginResponse } },
  }, async (req, reply) => finish(req, reply, await resetPasswordByEmail(db, failures, req.body.email, req.body.code, req.body.next, await schoolFor(req, req.body.schoolId))));

  app.post('/auth/password/reset', {
    config: strict,
    schema: {
      tags, security: [], summary: 'Forgot password: set a new one with an OTP sent to the account\'s mobile (ask for the OTP with /auth/otp/request)',
      body: z.object({ phone: z.string().min(10).max(16), code: z.string().regex(/^\d{4,6}$/), next: newPassword(), schoolId: z.string().uuid().optional() }),
      response: { 200: loginResponse },
    },
  }, async (req, reply) => finish(req, reply, await resetPasswordByOtp(db, failures, req.body.phone, req.body.code, req.body.next, req.body.schoolId)));

  app.post('/auth/login', {
    config: strict,
    schema: {
      tags, security: [], summary: 'Sign in with email/phone and password',
      body: z.object({ identifier: z.string().min(3).max(120), password: z.string().min(1).max(200), schoolId: z.string().uuid().optional() }),
      response: { 200: loginResponse },
    },
  }, async (req, reply) => finish(req, reply, await passwordLogin(db, failures, req.body.identifier, req.body.password, await schoolFor(req, req.body.schoolId))));

  app.post('/auth/otp/request', {
    config: strict,
    schema: {
      tags, security: [], summary: 'Send a login OTP to a mobile number',
      body: z.object({ phone: z.string().min(10).max(16) }),
      response: { 200: z.object({ sent: z.literal(true), expiresIn: z.number(), devCode: z.string().optional() }) },
    },
  }, async (req) => requestOtp(db, req.body.phone, config.OTP_DEV_ECHO));

  app.post('/auth/otp/verify', {
    config: strict,
    schema: {
      tags, security: [], summary: 'Verify OTP and sign in',
      body: z.object({ phone: z.string().min(10).max(16), code: z.string().regex(/^\d{4,6}$/), schoolId: z.string().uuid().optional() }),
      response: { 200: loginResponse },
    },
  }, async (req, reply) => finish(req, reply, await verifyOtp(db, req.body.phone, req.body.code, await schoolFor(req, req.body.schoolId))));

  app.post('/auth/refresh', {
    schema: { tags, security: [], summary: 'Get a new access token (uses the httpOnly refresh cookie)', response: { 200: z.object({ accessToken: z.string(), tokenType: z.literal('Bearer') }) } },
  }, async (req, reply) => {
    const raw = req.cookies[REFRESH_COOKIE];
    if (!raw) throw unauthorized();
    try {
      const s = await rotateSession(db, raw, req.headers['user-agent']);
      setCookie(reply, s.token, s.maxAgeSeconds);
      return { accessToken: app.jwt.sign({ sub: s.userId }), tokenType: 'Bearer' as const };
    } catch (err) {
      reply.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
      throw err;
    }
  });

  app.post('/auth/logout', {
    schema: { tags, security: [], summary: 'Sign out this device', response: { 200: z.object({ ok: z.boolean() }) } },
  }, async (req, reply) => {
    const raw = req.cookies[REFRESH_COOKIE];
    if (raw) await revokeSession(db, raw);
    reply.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
    return { ok: true };
  });

  app.get('/auth/me', {
    onRequest: [app.authenticate],
    schema: { tags, summary: 'Current user, role, permissions, school, children (parents), sections (teachers)' },
  }, async (req) => loadMe(db, authOf(req).userId, config));

  app.post('/auth/password', {
    onRequest: [app.authenticate],
    config: strict,
    schema: {
      tags, summary: 'Change own password (signs out every device, this one too)',
      body: z.object({ current: z.string().max(200).default(''), next: newPassword() }),
      response: { 200: z.object({ ok: z.boolean() }) },
    },
  }, async (req) => {
    await changePassword(db, authOf(req).userId, req.body.current, req.body.next);
    return { ok: true };
  });
};
