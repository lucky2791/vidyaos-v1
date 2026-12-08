import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { eq, sql } from 'drizzle-orm';
import { orm } from '../../core/orm.js';
import { subscriptionState } from '../../core/subscription.js';
import { todayIn } from '../../core/util.js';
import { biometricDevices, biometricPunches, plans, schools } from '../../db/schema.js';
import { getSettings } from '../settings/settings.service.js';
import { applyPunch, parseAttLog } from './biometric.service.js';

/**
 * What eSSL / ZKTeco machines call (the "ADMS" or push protocol). The addresses are fixed by the
 * machine, so they are at the top level, not under /api, and answers are plain text.
 *
 * The protocol has no password: a machine only says its serial number. Punches are therefore taken
 * from registered serials only, and a school can also lock a machine to its own internet address.
 */
export const iclockRoutes: FastifyPluginAsync = async (app) => {
  const { db, config } = app.deps;
  // The machine sends tab-separated text under various content types.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'string', bodyLimit: 1024 * 1024 }, (_req, body, done) => done(null, body));

  const text = (reply: FastifyReply, body: string, status = 200) => reply.status(status).type('text/plain; charset=utf-8').send(body);
  const query = (req: FastifyRequest) => req.query as { SN?: string; table?: string };

  /** The registered machine making this call, or null after answering why not. */
  async function machine(req: FastifyRequest, reply: FastifyReply) {
    const serial = (query(req).SN ?? '').trim().toUpperCase();
    const [d] = serial ? await db.system((tx) => orm(tx).select({
      id: biometricDevices.id, schoolId: biometricDevices.schoolId, serial: biometricDevices.serial, active: biometricDevices.active,
      lockedIp: biometricDevices.lockedIp, schoolStatus: schools.status, paidUntil: schools.paidUntil,
      excluded: plans.excludedModules, disabled: schools.disabledModules,
    }).from(biometricDevices)
      .innerJoin(schools, eq(schools.id, biometricDevices.schoolId))
      .leftJoin(plans, eq(plans.key, schools.plan))
      .where(eq(biometricDevices.serial, serial))) : [];
    // A refused machine keeps its records and sends them again later.
    if (!d) { text(reply, 'ERROR: this machine is not registered', 401); return null; }
    const off = !d.active || d.schoolStatus !== 'active' || d.excluded?.includes('biometric') || d.disabled?.includes('biometric')
      || subscriptionState(d.paidUntil, todayIn('Asia/Kolkata'), config.SUBSCRIPTION_GRACE_DAYS).state === 'read_only';
    if (off) { text(reply, 'ERROR: attendance machines are switched off', 403); return null; }
    if (d.lockedIp && d.lockedIp !== req.ip) { text(reply, 'ERROR: not accepted from this network', 403); return null; }
    await db.tenant({ schoolId: d.schoolId, userId: null }, (tx) => orm(tx).update(biometricDevices)
      .set({ lastSeenAt: sql`now()`, lastSeenIp: req.ip }).where(eq(biometricDevices.id, d.id)));
    return d;
  }

  const limit = { config: { rateLimit: { max: 600, timeWindow: '1 minute' } }, schema: { hide: true } };

  // First call after switching on: tell the machine to send attendance lines only (no fingerprints or photos), at once.
  app.get('/iclock/cdata', limit, async (req, reply) => {
    const d = await machine(req, reply);
    if (!d) return reply;
    return text(reply, [
      `GET OPTION FROM: ${d.serial}`, 'ATTLOGStamp=None', 'OPERLOGStamp=9999', 'ErrorDelay=30', 'Delay=10',
      'TransTimes=00:00;14:05', 'TransInterval=1', 'TransFlag=TransData AttLog', 'Realtime=1', 'Encrypt=None', '',
    ].join('\n'));
  });

  app.post('/iclock/cdata', limit, async (req, reply) => {
    const d = await machine(req, reply);
    if (!d) return reply;
    // Other tables carry user names and fingerprint templates: acknowledged and thrown away.
    if (query(req).table?.toUpperCase() !== 'ATTLOG') return text(reply, 'OK');
    const punches = parseAttLog(String(req.body ?? ''));
    await db.tenant({ schoolId: d.schoolId, userId: null }, async (tx) => {
      const tz = (await getSettings(tx, d.schoolId, ['school.timezone']))['school.timezone'];
      for (const p of punches) {
        const [row] = await orm(tx).insert(biometricPunches).values({
          schoolId: d.schoolId, deviceId: d.id, pin: p.pin, onDate: p.date, atTime: p.time,
          punchedAt: sql`(${`${p.date} ${p.time}`}::timestamp at time zone ${tz})`,
        }).onConflictDoNothing().returning({ id: biometricPunches.id });
        if (row) await applyPunch(tx, d.schoolId, row.id, p);
      }
    });
    if (punches.length) app.deps.cache.clear(d.schoolId);
    return text(reply, `OK: ${punches.length}`);
  });

  app.get('/iclock/getrequest', limit, async (req, reply) => ((await machine(req, reply)) ? text(reply, 'OK') : reply));
  app.post('/iclock/devicecmd', limit, async (req, reply) => ((await machine(req, reply)) ? text(reply, 'OK') : reply));
  app.get('/iclock/ping', limit, async (req, reply) => ((await machine(req, reply)) ? text(reply, 'OK') : reply));
};
