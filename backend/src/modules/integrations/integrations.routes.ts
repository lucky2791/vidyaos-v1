import { eq, sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import * as webpush from 'web-push';
import { z } from 'zod';
import { authOf, requirePlatform } from '../../core/context.js';
import type { Tx } from '../../core/db.js';
import { orm } from '../../core/orm.js';
import { platformSettings } from '../../db/schema.js';
import { AppError, badRequest } from '../../core/errors.js';
import { audit } from '../../core/util.js';
import { sendSms } from '../../jobs/sms.js';
import { mailReady, sendMail } from '../../jobs/mail.js';
import { testStorage } from '../../core/storage.js';
import { CASHFREE_API_VERSION, cashfreeBase } from '../fees/gateways.js';
import { checkAiKey } from '../ai/ai.service.js';
import { FIELDS, encrypt, runtimeConfig, savedValues, type Field } from './integrations.service.js';

/** Why a value cannot be saved, or null when it is fine. */
function problem(f: Field, v: string): string | null {
  if (f.options && !f.options.some((o) => o.value === v)) return 'Pick one of the listed values.';
  if (f.type === 'number' && !(/^\d{1,6}$/.test(v) && Number(v) <= 100_000)) return 'Enter a whole number from 0 to 100000.';
  if (f.check === 'url' && !/^https:\/\/\S+$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/\S*)?$/.test(v)) return 'Use an https:// address.';
  if (f.check === 'email' && !/^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(v)) return 'Enter an email address.';
  if (f.key === 'sms.otp_template' && !v.includes('{#var#}')) return 'The message must contain {#var#} where the code goes.';
  if (f.key === 'push.subject' && !/^(mailto:|https:\/\/)\S+$/.test(v)) return 'Start with mailto: or https://';
  if (f.key === 'push.public_key' && !/^[A-Za-z0-9_-]{87}$/.test(v)) return 'This does not look like a VAPID public key.';
  if (f.key === 'push.private_key' && !/^[A-Za-z0-9_-]{43}$/.test(v)) return 'This does not look like a VAPID private key.';
  return null;
}

export const integrationsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db, config } = app.deps;
  app.addHook('onRequest', app.authenticate);
  app.addHook('preHandler', requirePlatform);
  const tags = ['Integrations (platform)'];

  async function view(tx: Tx) {
    const saved = await savedValues(tx, config);
    return FIELDS.map(({ env, ...f }) => {
      const mine = saved.get(f.key);
      const fromEnv = env ? config[env] : undefined;
      const value = mine ?? (fromEnv === undefined ? '' : String(fromEnv));
      return {
        ...f,
        source: mine !== undefined ? 'saved' : value ? 'server' : 'none',
        // A secret is only ever shown as its last four characters.
        value: f.type === 'secret' ? '' : value,
        hint: f.type === 'secret' && value ? `••••${value.length > 8 ? value.slice(-4) : ''}` : null,
      };
    });
  }

  async function save(tx: Tx, userId: string, f: Field, value: string | null) {
    if (value === null) {
      await orm(tx).delete(platformSettings).where(eq(platformSettings.key, f.key));
      return;
    }
    const stored = f.type === 'secret' ? encrypt(config, value) : value;
    await orm(tx).insert(platformSettings).values({ key: f.key, value: stored, updatedBy: userId })
      .onConflictDoUpdate({ target: platformSettings.key, set: { value: stored, updatedBy: userId, updatedAt: sql`now()` } });
  }

  app.get('/platform/integrations', { schema: { tags, summary: 'Keys of outside services (secrets are masked)' } },
    async () => db.system(view));

  app.put('/platform/integrations', {
    schema: {
      tags, summary: 'Save keys. A string saves it, null removes the saved value, a missing key is left alone.',
      body: z.object({ values: z.record(z.string(), z.string().trim().max(500).nullable()) }),
    },
  }, async (req) => {
    const a = authOf(req);
    const changes = Object.entries(req.body.values).map(([key, raw]) => {
      const f = FIELDS.find((x) => x.key === key);
      if (!f) throw badRequest(`Unknown setting: ${key}`);
      const value = raw === '' ? null : raw;
      const why = value === null ? null : problem(f, value);
      if (why) throw badRequest(`${f.label}: ${why}`);
      return { f, value };
    });
    return db.system(async (tx) => {
      for (const c of changes) await save(tx, a.userId, c.f, c.value);
      // Only the names of the changed settings are logged, never their values.
      await audit(tx, req, { schoolId: null, userId: a.userId, action: 'integrations.updated', entity: 'platform', meta: { keys: changes.map((c) => c.f.key) } });
      return view(tx);
    });
  });

  app.post('/platform/integrations/push/generate', { schema: { tags, summary: 'Create new push keys (devices must turn notifications on again)' } },
    async (req) => db.system(async (tx) => {
      const a = authOf(req);
      const keys = webpush.generateVAPIDKeys();
      await save(tx, a.userId, FIELDS.find((f) => f.key === 'push.public_key')!, keys.publicKey);
      await save(tx, a.userId, FIELDS.find((f) => f.key === 'push.private_key')!, keys.privateKey);
      await audit(tx, req, { schoolId: null, userId: a.userId, action: 'integrations.push_keys_generated', entity: 'platform' });
      return view(tx);
    }));

  app.post('/platform/integrations/test', {
    config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
    schema: { tags, summary: 'Check a saved key by calling the service', body: z.object({ target: z.enum(['ai', 'razorpay', 'cashfree', 'sms', 'mail', 'storage']), phone: z.string().regex(/^\+?\d{10,15}$/).optional(), email: z.string().email().max(120).optional() }) },
  }, async (req) => {
    const rc = await runtimeConfig(db, config);
    const { target, phone } = req.body;
    if (target === 'ai') {
      if (!rc.AI_API_KEY) throw badRequest('Save an API key first.');
      await checkAiKey(rc);
      return { message: 'The key works and the model is available.' };
    }
    if (target === 'razorpay') {
      if (!rc.RAZORPAY_KEY_ID || !rc.RAZORPAY_KEY_SECRET) throw badRequest('Save the key ID and secret first.');
      const res = await fetch('https://api.razorpay.com/v1/payments?count=1', {
        headers: { Authorization: 'Basic ' + Buffer.from(`${rc.RAZORPAY_KEY_ID}:${rc.RAZORPAY_KEY_SECRET}`).toString('base64') },
        signal: AbortSignal.timeout(15_000),
      }).catch(() => null);
      if (!res?.ok) throw new AppError(502, 'TEST_FAILED', res ? `Razorpay answered with HTTP ${res.status}.` : 'Razorpay could not be reached.');
      return { message: 'Razorpay accepted the keys.' };
    }
    if (target === 'cashfree') {
      const id = rc.keys['cashfree.app_id'];
      const secret = rc.keys['cashfree.secret_key'];
      if (!id || !secret) throw badRequest('Save the App ID and secret key first.');
      // An order that cannot exist: "not found" proves the keys were accepted.
      const res = await fetch(`${cashfreeBase(rc.keys['cashfree.mode'] === 'production' ? 'production' : 'sandbox')}/orders/vos_key_check`, {
        headers: { 'x-api-version': CASHFREE_API_VERSION, 'x-client-id': id, 'x-client-secret': secret }, signal: AbortSignal.timeout(15_000),
      }).catch(() => null);
      if (!res || (res.status !== 404 && !res.ok)) throw new AppError(502, 'TEST_FAILED', res ? `Cashfree answered with HTTP ${res.status}.` : 'Cashfree could not be reached.');
      return { message: 'Cashfree accepted the keys.' };
    }
    if (target === 'storage') {
      try {
        return { message: await testStorage(rc) };
      } catch (err: any) {
        throw new AppError(502, 'TEST_FAILED', String(err?.message).slice(0, 160));
      }
    }
    if (target === 'mail') {
      if (!mailReady(rc)) throw badRequest('Choose a provider, enter the From address and save first.');
      if (!req.body.email) throw badRequest('Enter an email address for the test message.');
      try {
        await sendMail(rc, () => {}, { to: req.body.email, subject: 'VidyaOS test email', text: 'This is a test email from VidyaOS.' });
      } catch (err: any) {
        throw new AppError(502, 'TEST_FAILED', String(err?.message).slice(0, 160));
      }
      return { message: 'The provider accepted the email.' };
    }
    if (rc.SMS_PROVIDER === 'log') throw badRequest('Choose an SMS provider and save first.');
    if (!phone) throw badRequest('Enter a mobile number for the test message.');
    try {
      // A made-up code, so providers that only accept the OTP template can be tested too.
      await sendSms(rc, () => {}, phone, '123456 is a VidyaOS test code.', 'otp', { code: '123456' });
    } catch (err: any) {
      throw new AppError(502, 'TEST_FAILED', String(err?.message).slice(0, 160));
    }
    return { message: 'The provider accepted the message.' };
  });
};
