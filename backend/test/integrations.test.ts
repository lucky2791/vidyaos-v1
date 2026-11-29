import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decrypt, encrypt } from '../src/modules/integrations/integrations.service.js';
import { call, closeApp, config, getApp, login, ownerDb, parentLogin, worker } from './helpers.js';

/** A stand-in for the outside services, so no test leaves this computer. */
const seen: { path: string; headers: any; body: any }[] = [];
let server: Server;
let base = '';
let aiStatus = 200;
let stopReason = 'end_turn';

describe('integrations set by the platform admin', () => {
  let platform: string, admin: string, parent: string;

  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        seen.push({ path: req.url!, headers: req.headers, body: raw ? JSON.parse(raw) : null });
        res.setHeader('content-type', 'application/json');
        if (req.url!.startsWith('/sms')) return res.end('{}');
        res.statusCode = aiStatus;
        if (aiStatus !== 200) return res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'bad key' } }));
        if (req.url!.startsWith('/v1/models/')) return res.end(JSON.stringify({ type: 'model', id: 'claude-opus-5-5' }));
        res.end(JSON.stringify({
          id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: stopReason, usage: { input_tokens: 1, output_tokens: 1 },
          content: [{ type: 'text', text: JSON.stringify({ title: 'Holiday on Friday', body: 'The school is closed on Friday.' }) }],
        }));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
    process.env.ANTHROPIC_BASE_URL = base;
    platform = await login('admin@ethersoftex.org');
    admin = await login('admin@kvp.school');
    parent = await parentLogin();
  });
  afterAll(async () => {
    delete process.env.ANTHROPIC_BASE_URL;
    await call(platform, 'PUT', '/api/platform/integrations', { values: Object.fromEntries(['sms.provider', 'sms.webhook_url', 'sms.webhook_token', 'razorpay.key_id', 'razorpay.key_secret', 'ai.api_key', 'ai.monthly_limit', 'push.public_key', 'push.private_key'].map((k) => [k, null])) });
    server.close();
    await closeApp();
  });

  const put = (values: Record<string, string | null>, token = platform) => call(token, 'PUT', '/api/platform/integrations', { values });
  const draft = () => call(admin, 'POST', '/api/ai/circular-draft', { instruction: 'School closed on Friday', language: 'english' });

  it('encrypts secrets', () => {
    const stored = encrypt(config, 'sk-secret-value');
    expect(stored).not.toContain('sk-secret');
    expect(decrypt(config, stored)).toBe('sk-secret-value');
    expect(decrypt({ ...config, SECRETS_KEY: 'another-key-another-key-another-key' }, stored)).toBeNull();
  });

  it('is for the platform admin only', async () => {
    for (const token of [admin, parent]) {
      expect((await call(token, 'GET', '/api/platform/integrations')).status).toBe(403);
      expect((await put({ 'ai.api_key': 'x' }, token)).status).toBe(403);
    }
    expect((await call(null, 'GET', '/api/platform/integrations')).status).toBe(401);
  });

  it('saves keys without ever returning or storing a secret in the clear', async () => {
    expect((await put({ 'nope.key': 'x' })).status).toBe(400);
    expect((await put({ 'sms.webhook_url': 'http://example.com/sms' })).status).toBe(400);
    expect((await put({ 'ai.monthly_limit': 'many' })).status).toBe(400);
    const saved = await put({ 'razorpay.key_id': 'rzp_test_abc', 'razorpay.key_secret': 'topsecretvalue1234' });
    expect(saved.status).toBe(200);
    expect(saved.raw).not.toContain('topsecretvalue');
    expect(saved.body.find((f: any) => f.key === 'razorpay.key_secret')).toMatchObject({ source: 'saved', value: '', hint: '••••1234' });
    const db = ownerDb();
    const rows = await db.system((tx) => tx<any[]>`select value from platform_settings where key = 'razorpay.key_secret'`);
    const logs = await db.system((tx) => tx<any[]>`select meta::text as meta from audit_log where action = 'integrations.updated'`);
    await db.close();
    expect(rows[0].value).not.toContain('topsecretvalue');
    expect(JSON.stringify(logs)).not.toContain('topsecretvalue');
  });

  it('keeps AI off until a key is saved, then drafts within the monthly limit', async () => {
    expect((await call(admin, 'GET', '/api/ai/status')).body).toEqual({ enabled: false, remaining: 0 });
    expect((await draft()).status).toBe(503);
    await put({ 'ai.api_key': 'sk-ant-test-key', 'ai.monthly_limit': '2' });
    expect((await call(platform, 'POST', '/api/platform/integrations/test', { target: 'ai' })).status).toBe(200);
    expect((await call(parent, 'POST', '/api/ai/circular-draft', { instruction: 'hello there' })).status).toBe(403);

    const first = await draft();
    expect(first.body).toMatchObject({ title: 'Holiday on Friday', remaining: 1 });
    const sent = seen.filter((s) => s.path.startsWith('/v1/messages')).at(-1)!;
    expect(sent.headers.authorization).toBe('Bearer sk-ant-test-key'); // the SDK sends the API key this way
    expect(sent.body.model).toBe('claude-opus-5-5');
    expect(sent.body.fallbacks).toBe('default');

    // Failures and refusals do not use up the allowance.
    aiStatus = 401;
    expect((await draft()).body.error.code).toBe('AI_KEY_REJECTED');
    aiStatus = 200;
    stopReason = 'refusal';
    expect((await draft()).status).toBe(422);
    stopReason = 'end_turn';
    expect((await call(admin, 'GET', '/api/ai/status')).body.remaining).toBe(1);
    expect((await draft()).status).toBe(200);
    expect((await draft()).status).toBe(429);
  });

  it('answers questions from totals only: no names, phone numbers or ids leave the school', async () => {
    await put({ 'ai.monthly_limit': '50' });
    const ask = (token: string) => call(token, 'POST', '/api/ai/ask', { question: 'Which class has the most pending fees?' });
    expect((await ask(parent)).status).toBe(403);
    expect((await ask(await login('teacher@kvp.school'))).status).toBe(403);
    const res = await ask(admin);
    expect(res.status).toBe(200);
    expect(res.body.answer).toContain('Holiday on Friday'); // whatever the stand-in replies

    const message = seen.filter((s) => s.path.startsWith('/v1/messages')).at(-1)!.body.messages[0].content as string;
    expect(message).toContain('feesPendingByClass');
    expect(message).toContain('attendanceLast30DaysByClass');
    expect(message).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/);
    const db = ownerDb();
    const people = await db.system((tx) => tx<{ name: string }[]>`
      select name from users union select first_name || ' ' || last_name from students
      union select phone from users where phone is not null`);
    await db.close();
    expect(people.length).toBeGreaterThan(500);
    expect(people.filter((p) => message.includes(p.name))).toEqual([]);

    // The accountant sees fees but not attendance, and the AI gets the same.
    expect((await ask(await login('accounts@kvp.school'))).status).toBe(200);
    const theirs = seen.filter((s) => s.path.startsWith('/v1/messages')).at(-1)!.body.messages[0].content as string;
    expect(theirs).toContain('feesPendingByClass');
    expect(theirs).not.toContain('attendanceLast30DaysByClass');
  });

  it('sends OTP messages through the saved SMS webhook without a restart', async () => {
    await put({ 'sms.provider': 'webhook', 'sms.webhook_url': `${base}/sms`, 'sms.webhook_token': 'hook-token-123456' });
    expect((await call(null, 'POST', '/api/auth/otp/request', { phone: '9876500001' })).status).toBe(200);
    const w = worker(await getApp());
    while ((await w.tick()) > 0);
    const sms = seen.filter((s) => s.path === '/sms').at(-1)!;
    expect(sms.headers.authorization).toBe('Bearer hook-token-123456');
    expect(sms.body.template).toBe('otp');
  });

  it('generates push keys and serves the new public key', async () => {
    expect((await call(platform, 'POST', '/api/platform/integrations/push/generate')).status).toBe(200);
    const key = await call(admin, 'GET', '/api/push/vapid-key');
    expect(key.body.publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/);
  });
});
