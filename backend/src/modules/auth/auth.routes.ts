import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { unauthorized } from '../../core/errors.js';
import { FailedLogins } from '../../core/attempts.js';
import { authOf } from '../../core/context.js';
import {
  REFRESH_COOKIE, changePassword, createSession, loadMe, passwordLogin, requestOtp, revokeSession, rotateSession,
  verifyOtp, type LoginResult,
} from './auth.service.js';

const profile = z.object({
  userId: z.string(), schoolId: z.string().nullable(), schoolName: z.string().nullable(), role: z.string().nullable(), name: z.string(),
});
const loginResponse = z.union([
  z.object({ accessToken: z.string(), tokenType: z.literal('Bearer') }),
  z.object({ needsProfile: z.literal(true), profiles: z.array(profile) }),
]);

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;
  const secure = config.NODE_ENV === 'production';
  const tags = ['Auth'];
  const failures = new FailedLogins();
  const strict = { rateLimit: { max: config.NODE_ENV === 'test' ? 10_000 : config.AUTH_RATE_LIMIT_PER_MIN, timeWindow: '1 minute' } };

  const setCookie = (reply: FastifyReply, token: string, maxAge: number) =>
    reply.setCookie(REFRESH_COOKIE, token, { httpOnly: true, secure, sameSite: 'lax', path: '/api/auth', maxAge });

  async function finish(req: FastifyRequest, reply: FastifyReply, result: LoginResult) {
    if (result.kind === 'choose') return { needsProfile: true as const, profiles: result.profiles };
    const session = await createSession(db, result.userId, req.headers['user-agent']);
    setCookie(reply, session.token, session.maxAgeSeconds);
    return { accessToken: app.jwt.sign({ sub: result.userId }), tokenType: 'Bearer' as const };
  }

  app.post('/auth/login', {
    config: strict,
    schema: {
      tags, security: [], summary: 'Sign in with email/phone and password',
      body: z.object({ identifier: z.string().min(3).max(120), password: z.string().min(1).max(200), schoolId: z.string().uuid().optional() }),
      response: { 200: loginResponse },
    },
  }, async (req, reply) => finish(req, reply, await passwordLogin(db, failures, req.body.identifier, req.body.password, req.body.schoolId)));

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
  }, async (req, reply) => finish(req, reply, await verifyOtp(db, req.body.phone, req.body.code, req.body.schoolId)));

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
      tags, summary: 'Change own password (signs out other devices)',
      body: z.object({ current: z.string().max(200).default(''), next: z.string().min(8).max(200) }),
      response: { 200: z.object({ ok: z.boolean() }) },
    },
  }, async (req) => {
    await changePassword(db, authOf(req).userId, req.body.current, req.body.next);
    return { ok: true };
  });
};
