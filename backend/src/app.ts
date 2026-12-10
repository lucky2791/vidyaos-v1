import { eq, sql } from 'drizzle-orm';
import Fastify, { type FastifyError, type FastifyInstance, type FastifyServerOptions } from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Config } from './config.js';
import { Db, createSql } from './core/db.js';
import { orm } from './core/orm.js';
import { plans, roles, schools, users } from './db/schema.js';
import { SchoolCache } from './core/cache.js';
import { ErrorLog } from './core/errorlog.js';
import { AppError, badRequest, fromPgError, unauthorized } from './core/errors.js';
import { APP_CSP } from './core/csp.js';
import { MODULES, moduleOf } from './core/modules.js';
import { allowedWhenReadOnly, subscriptionState } from './core/subscription.js';
import { todayIn } from './core/util.js';
import { schoolMoneyRoutes } from './modules/schools/money.routes.js';
import { dataExportRoutes } from './modules/schools/export.routes.js';
import type { AuthContext } from './core/context.js';
import { PARENT_ROLE } from './core/permissions.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { schoolsRoutes } from './modules/schools/schools.routes.js';
import { settingsRoutes } from './modules/settings/settings.routes.js';
import { usersRoutes } from './modules/users/users.routes.js';
import { academicsRoutes } from './modules/academics/academics.routes.js';
import { studentsRoutes } from './modules/students/students.routes.js';
import { attendanceRoutes } from './modules/attendance/attendance.routes.js';
import { feesRoutes } from './modules/fees/fees.routes.js';
import { paymentsRoutes } from './modules/fees/payments.routes.js';
import { circularsRoutes } from './modules/comms/circulars.routes.js';
import { notificationsRoutes } from './modules/comms/notifications.routes.js';
import { dashboardRoutes } from './modules/dashboard/dashboard.routes.js';
import { reportsRoutes } from './modules/reports/reports.routes.js';
import { sheetsRoutes } from './modules/reports/sheets.routes.js';
import { payrollRoutes } from './modules/hr/payroll.routes.js';
import { gpsRoutes } from './modules/hr/gps.routes.js';
import { auditRoutes } from './modules/audit/audit.routes.js';
import { parentRoutes } from './modules/parent/parent.routes.js';
import { timetableRoutes } from './modules/timetable/timetable.routes.js';
import { homeworkRoutes } from './modules/homework/homework.routes.js';
import { leaveRoutes } from './modules/leave/leave.routes.js';
import { sportsRoutes } from './modules/sports/sports.routes.js';
import { canteenRoutes } from './modules/canteen/canteen.routes.js';
import { hrDeskRoutes } from './modules/hr/hrdesk.routes.js';
import { storeRoutes } from './modules/store/store.routes.js';
import { campusRoutes } from './modules/campus/campus.routes.js';
import { officeRoutes } from './modules/office/office.routes.js';
import { familyParentRoutes, familyStaffRoutes } from './modules/family/family.routes.js';
import { counsellorParentRoutes, counsellorRoutes } from './modules/counsellor/counsellor.routes.js';
import { academicRoutes } from './modules/academic/academic.routes.js';
import { leaderRoutes } from './modules/leader/leader.routes.js';
import { libraryRoutes } from './modules/library/library.routes.js';
import { examsRoutes } from './modules/exams/exams.routes.js';
import { messagesRoutes } from './modules/messages/messages.routes.js';
import { hrRoutes } from './modules/hr/hr.routes.js';
import { pickupRoutes } from './modules/pickup/pickup.routes.js';
import { integrationsRoutes } from './modules/integrations/integrations.routes.js';
import { aiRoutes } from './modules/ai/ai.routes.js';
import { transportRoutes } from './modules/transport/transport.routes.js';
import { healthRoutes } from './modules/platform/health.routes.js';
import { platformRoutes } from './modules/platform/platform.routes.js';
import { plansRoutes } from './modules/platform/plans.routes.js';
import { signupRoutes } from './modules/public/signup.routes.js';
import { leadsRoutes } from './modules/public/leads.routes.js';
import { websiteRoutes } from './modules/platform/website.routes.js';
import { accountsRoutes } from './modules/accounts/accounts.routes.js';
import { studentFeesRoutes } from './modules/fees/studentfees.routes.js';
import { lifecycleRoutes } from './modules/students/lifecycle.routes.js';
import { controlsRoutes } from './modules/accounts/controls.routes.js';
import { teacherRoutes } from './modules/teachers/teacher.routes.js';
import { platformAccountsRoutes } from './modules/platform/accounts.routes.js';
import { subjectRoutes } from './modules/academics/subjects.routes.js';
import { cardRoutes } from './modules/cards/cards.routes.js';
import { biometricRoutes } from './modules/biometric/biometric.routes.js';
import { iclockRoutes } from './modules/biometric/iclock.routes.js';

export const API_VERSION = '1.0.0';

function hasNul(value: unknown, depth = 0): boolean {
  if (typeof value === 'string') return value.includes('\u0000');
  if (!value || typeof value !== 'object' || depth > 20 || Buffer.isBuffer(value)) return false;
  return Object.values(value).some((v) => hasNul(v, depth + 1));
}

export async function buildApp(config: Config, opts: { db?: Db; logger?: boolean } = {}): Promise<FastifyInstance> {
  // Believing the header from anyone would let a caller pick a new address for every try.
  const t = config.TRUST_PROXY;
  const trustProxy = (/^\d+$/.test(t) ? Number(t) : t === 'false' ? false : t) as FastifyServerOptions['trustProxy'];
  const app = Fastify({
    logger: opts.logger === false ? false : { level: config.LOG_LEVEL, redact: ['req.headers.authorization', 'req.headers.cookie'] },
    trustProxy,
    bodyLimit: 5 * 1024 * 1024,
    genReqId: () => crypto.randomUUID(),
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const db = opts.db ?? new Db(createSql(config.DATABASE_URL_APP, config.DB_POOL_MAX));
  const cache = new SchoolCache();
  const errors = new ErrorLog();
  app.decorate('deps', { db, config, cache, errors });
  // A change made by anyone in a school makes that school's cached summaries stale.
  app.addHook('onSend', async (req, reply, payload) => {
    // Answers hold pupils' and staff details: nothing keeps a copy unless the route says it may.
    if (req.url.startsWith('/api/') && !reply.getHeader('cache-control')) reply.header('Cache-Control', 'no-store');
    // A running bus sends its position every few seconds; no cached summary depends on it.
    const changes = req.method !== 'GET' && !req.routeOptions.url?.endsWith('/location');
    if (changes && reply.statusCode < 400) signedIn.clear();
    if (changes && reply.statusCode < 400 && req.auth?.schoolId) cache.clear(req.auth.schoolId);
    return payload;
  });
  app.addHook('onClose', async () => { if (!opts.db) await db.close(); });

  // ── Security & platform plugins ──────────────────────────────────────────
  // The policy is for the app's pages on a real server; the developer docs page would break under it.
  await app.register(helmet, { contentSecurityPolicy: config.NODE_ENV === 'production' && !config.API_DOCS ? { useDefaults: false, directives: APP_CSP } : false, crossOriginEmbedderPolicy: false });
  await app.register(cors, { origin: config.CORS_ORIGINS.split(',').map((s) => s.trim()), credentials: true });
  await app.register(cookie);
  await app.register(jwt, { secret: config.JWT_SECRET, sign: { expiresIn: config.JWT_ACCESS_TTL } });
  await app.register(rateLimit, { global: true, max: config.NODE_ENV === 'test' ? 100_000 : config.API_RATE_LIMIT_PER_MIN, timeWindow: '1 minute' });

  await app.register(swagger, {
    openapi: {
      info: {
        title: 'VidyaOS API',
        version: API_VERSION,
        description:
          'School management SaaS API. Authenticate with `POST /api/auth/login`, then send `Authorization: Bearer <accessToken>`. ' +
          'Money is always in paise (₹1 = 100). Dates are `YYYY-MM-DD` in the school time zone.',
      },
      servers: [{ url: '/' }],
      components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
      security: [{ bearer: [] }],
    },
    transform: jsonSchemaTransform,
  });
  // The list of every address is for developers, not for the internet.
  if (config.NODE_ENV !== 'production' || config.API_DOCS) await app.register(swaggerUi, { routePrefix: '/api/docs' });

  // ── Authentication: verify JWT, then load the current user fresh from the DB ──
  app.decorateRequest('auth', null as unknown as AuthContext);
  const lookup = (userId: string) => db.system((tx) => orm(tx).select({
    id: users.id, schoolId: users.schoolId, name: users.name, status: users.status, isPlatformAdmin: users.isPlatformAdmin, platformRole: users.platformRole, totpEnabledAt: users.totpEnabledAt,
    paidUntil: schools.paidUntil, excludedModules: plans.excludedModules, disabledModules: schools.disabledModules, roleKey: roles.key,
    permissions: sql<string[]>`coalesce(${roles.permissions}, '{}')`, schoolStatus: schools.status,
  }).from(users)
    .leftJoin(roles, eq(roles.id, users.roleId))
    .leftJoin(schools, eq(schools.id, users.schoolId))
    .leftJoin(plans, eq(plans.key, schools.plan))
    .where(eq(users.id, userId)));
  // Off by default. A change made through this server clears it, so only changes made elsewhere wait.
  const signedIn = new Map<string, { until: number; row: Awaited<ReturnType<typeof lookup>>[number] | undefined }>();
  const signedInFor = async (userId: string) => {
    const hit = signedIn.get(userId);
    if (hit && hit.until > Date.now()) return hit.row;
    const [row] = await lookup(userId);
    if (config.AUTH_CACHE_SECONDS > 0) {
      if (signedIn.size > 2000) signedIn.clear();
      signedIn.set(userId, { until: Date.now() + config.AUTH_CACHE_SECONDS * 1000, row });
    }
    return row;
  };
  app.decorate('authenticate', async (req) => {
    let payload: { sub?: string; purpose?: string };
    try {
      payload = await req.jwtVerify<{ sub?: string; purpose?: string }>();
    } catch {
      throw unauthorized();
    }
    // A ticket for the second sign-in step is not an access token.
    if (!payload.sub || payload.purpose) throw unauthorized();
    const userId = payload.sub;
    const row = await signedInFor(userId);
    if (!row || row.status !== 'active') throw unauthorized('Your account is disabled.');
    if (row.schoolId && row.schoolStatus !== 'active') throw new AppError(403, 'SCHOOL_SUSPENDED', 'This school account is suspended.');
    if (config.REQUIRE_PLATFORM_2FA && row.isPlatformAdmin && !row.totpEnabledAt && !req.url.startsWith('/api/auth/')) {
      throw new AppError(403, 'TWO_STEP_REQUIRED', 'Turn on two-step sign-in under My account to use the platform console.');
    }
    const part = moduleOf(req.url);
    if (row.schoolId && part && row.excludedModules?.includes(part)) {
      throw new AppError(403, 'NOT_IN_PLAN', `${MODULES[part]} is not part of your school's plan.`);
    }
    if (row.schoolId && part && row.disabledModules?.includes(part)) {
      throw new AppError(403, 'MODULE_OFF', `${MODULES[part]} is switched off for your school.`);
    }
    // After the grace period a school can read and export, but not change.
    if (row.schoolId && !allowedWhenReadOnly(req.method, req.url) && subscriptionState(row.paidUntil, todayIn('Asia/Kolkata'), config.SUBSCRIPTION_GRACE_DAYS).state === 'read_only') {
      throw new AppError(402, 'SUBSCRIPTION_EXPIRED', row.roleKey === PARENT_ROLE
        ? "Your school's VidyaOS plan has ended. Please contact the school office."
        : "Your school's plan has ended, so VidyaOS is read-only. Renew under Plan & billing.");
    }
    req.auth = {
      userId: row.id,
      schoolId: row.schoolId,
      name: row.name,
      roleKey: row.roleKey,
      permissions: new Set(row.permissions),
      isPlatformAdmin: row.isPlatformAdmin,
      platformRole: row.isPlatformAdmin ? row.platformRole : null,
      isParent: row.roleKey === PARENT_ROLE,
    };
  });

  // Treat empty query-string values (?classId=) as "not given".
  app.addHook('preValidation', async (req) => {
    const q = req.query as Record<string, unknown> | undefined;
    if (q && typeof q === 'object') for (const k of Object.keys(q)) if (q[k] === '') delete q[k];
    // The database cannot store a NUL character; say so instead of failing.
    if (hasNul(req.query) || hasNul(req.body)) throw badRequest('The request contains a character that cannot be saved.');
  });

  // ── Errors: one JSON shape { error: { code, message, details? } } ─────────
  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      const fields: Record<string, string> = {};
      for (const v of err.validation) {
        const p = (v.instancePath || '').replace(/^\//, '').replace(/\//g, '.') || String((v.params as any)?.issue?.path?.join('.') ?? '');
        fields[p || '_'] = v.message ?? 'Invalid value';
      }
      return reply.status(400).send({ error: { code: 'VALIDATION', message: 'Please check the highlighted fields.', details: { fields } } });
    }
    const known = err instanceof AppError ? err : fromPgError(err);
    if (known) {
      return reply.status(known.status).send({ error: { code: known.code, message: known.message, details: known.details } });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.status(err.statusCode).send({ error: { code: err.code ?? 'BAD_REQUEST', message: err.message } });
    }
    req.log.error({ err }, 'unhandled error');
    errors.add(req.method, req.routeOptions.url ?? 'unknown', err);
    return reply.status(500).send({ error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' } });
  });

  // ── Routes ───────────────────────────────────────────────────────────────
  app.get('/api/health', { schema: { hide: true } }, async () => {
    await db.sql`select 1`;
    return { ok: true, version: API_VERSION, time: new Date().toISOString() };
  });

  const modules = [
    authRoutes, schoolsRoutes, settingsRoutes, usersRoutes, academicsRoutes, studentsRoutes,
    attendanceRoutes, feesRoutes, paymentsRoutes, circularsRoutes, notificationsRoutes,
    dashboardRoutes, reportsRoutes, sheetsRoutes, payrollRoutes, gpsRoutes, auditRoutes, parentRoutes, timetableRoutes, homeworkRoutes, leaveRoutes, libraryRoutes, sportsRoutes, canteenRoutes, officeRoutes, hrDeskRoutes, storeRoutes, campusRoutes, leaderRoutes, academicRoutes, counsellorRoutes, counsellorParentRoutes, familyStaffRoutes, familyParentRoutes, examsRoutes, messagesRoutes, hrRoutes, pickupRoutes, integrationsRoutes, aiRoutes, transportRoutes, healthRoutes, platformRoutes, plansRoutes, signupRoutes, leadsRoutes, websiteRoutes, schoolMoneyRoutes, dataExportRoutes, accountsRoutes, platformAccountsRoutes, studentFeesRoutes, lifecycleRoutes, controlsRoutes, teacherRoutes, biometricRoutes, cardRoutes, subjectRoutes,
  ];
  for (const m of modules) await app.register(m, { prefix: '/api' });
  // Attendance machines call fixed addresses of their own.
  await app.register(iclockRoutes);

  // ── Optional: serve the built PWA from the same origin (single-container deploy) ──
  if (config.SERVE_WEB_DIST && existsSync(config.SERVE_WEB_DIST)) {
    const root = path.resolve(config.SERVE_WEB_DIST);
    await app.register(fastifyStatic, {
      root,
      wildcard: false,
      cacheControl: false,
      // The file server passes Fastify's reply here.
      setHeaders: (reply, file) => {
        if (file.endsWith('sw.js') || file.endsWith('.webmanifest') || file.endsWith('index.html')) {
          reply.header('Cache-Control', 'no-cache');
        } else if (file.includes(`${path.sep}assets${path.sep}`)) {
          reply.header('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found.' } });
      return reply.header('Cache-Control', 'no-cache').sendFile('index.html');
    });
  } else {
    app.setNotFoundHandler((_req, reply) => reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found.' } }));
  }

  return app;
}
