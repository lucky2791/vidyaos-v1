import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { sendMail } from '../src/jobs/mail.js';
import { sendSms } from '../src/jobs/sms.js';
import { DEFAULT_OTP_TEMPLATE, type Runtime } from '../src/modules/integrations/integrations.service.js';
import { PASSWORD, call, closeApp, config, getApp, login, ownerDb, worker } from './helpers.js';

// No message leaves this computer: every provider call is caught here.
const sent: { url: string; init: RequestInit }[] = [];
let answer: () => Response;
beforeEach(() => {
  sent.length = 0;
  answer = () => Response.json({ ErrorCode: '000', ErrorMessage: 'Done', return: true });
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init: RequestInit = {}) => { sent.push({ url: String(url), init }); return answer(); }));
});
afterEach(() => vi.unstubAllGlobals());

const rc = (keys: Record<string, string>, extra: Partial<Runtime> = {}) => ({ ...config, ...extra, keys }) as unknown as Runtime;
const quiet = () => {};
const header = (name: string) => (sent[0]!.init.headers as Record<string, string>)[name];
const body = () => JSON.parse(String(sent[0]!.init.body));

describe('SMS providers', () => {
  const otp = (keys: Record<string, string>, provider: Runtime['SMS_PROVIDER']) => sendSms(rc(keys, { SMS_PROVIDER: provider }), quiet, '+919876500001', '123456 is your code', 'otp', { code: '123456' });
  const fortius = { 'sms.fortius_user': 'u', 'sms.fortius_password': 'p&=?', 'sms.fortius_sender': 'ESOFTX' };

  it('SMS Fortius: sends the approved template with the code, and reads its error code', async () => {
    await otp(fortius, 'smsfortius');
    const url = new URL(sent[0]!.url);
    expect(url.origin + url.pathname).toBe('https://smsfortius.net/api/mt/SendSMS');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      user: 'u', password: 'p&=?', senderid: 'ESOFTX', channel: 'Trans', DCS: '0', flashsms: '0', number: '919876500001', route: '02',
      text: "Dear Customer, Your login OTP is 123456. Don't share with anyone. Ethersoftex Private Limited.",
    });
    expect(DEFAULT_OTP_TEMPLATE).toContain('{#var#}');
    answer = () => Response.json({ ErrorCode: '006', ErrorMessage: 'Invalid template' });
    await expect(otp(fortius, 'smsfortius')).rejects.toThrow('Invalid template');
    await expect(otp({}, 'smsfortius')).rejects.toThrow('not set up');
  });

  it('Fast2SMS and Twilio use their own forms', async () => {
    await otp({ 'sms.fast2sms_key': 'k', 'sms.fast2sms_sender': 'ESOFTX', 'sms.fast2sms_template': '101' }, 'fast2sms');
    expect(header('Authorization')).toBe('k');
    expect(body()).toMatchObject({ route: 'dlt', sender_id: 'ESOFTX', message: 101, variables_values: '123456', numbers: '9876500001' });
    sent.length = 0;
    await otp({ 'sms.twilio_sid': 'AC1', 'sms.twilio_token': 't', 'sms.twilio_from': 'MG9' }, 'twilio');
    expect(sent[0]!.url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json');
    expect(Object.fromEntries(sent[0]!.init.body as URLSearchParams)).toEqual({ To: '+919876500001', MessagingServiceSid: 'MG9', Body: '123456 is your code' });
  });

  it('when off, only writes to the log and calls nothing', async () => {
    const lines: string[] = [];
    await sendSms(rc({}, { SMS_PROVIDER: 'log' }), (m) => lines.push(m), '+919876500001', 'hello', 'otp', {});
    expect(lines[0]).toContain('hello');
    expect(sent).toHaveLength(0);
  });
});

describe('email providers', () => {
  const mail = { to: 'a@example.com', subject: 'Hi', text: 'Body <b>' };
  const base = { 'mail.from': 'no-reply@school.example', 'mail.from_name': 'VidyaOS' };

  it('builds the request of each provider', async () => {
    const cases = [
      ['resend', 'mail.resend_key', 'https://api.resend.com/emails', 'Authorization', 'Bearer K'],
      ['sendgrid', 'mail.sendgrid_key', 'https://api.sendgrid.com/v3/mail/send', 'Authorization', 'Bearer K'],
      ['brevo', 'mail.brevo_key', 'https://api.brevo.com/v3/smtp/email', 'api-key', 'K'],
      ['postmark', 'mail.postmark_token', 'https://api.postmarkapp.com/email', 'X-Postmark-Server-Token', 'K'],
    ] as const;
    for (const [provider, key, url, name, value] of cases) {
      sent.length = 0;
      answer = () => Response.json({ ErrorCode: 0 });
      await sendMail(rc({ ...base, 'mail.provider': provider, [key]: 'K' }), quiet, mail);
      expect([sent[0]!.url, header(name)]).toEqual([url, value]);
      expect(JSON.stringify(body())).toContain('a@example.com');
    }
  });

  it('reports a refusal and a missing setting', async () => {
    answer = () => new Response('no', { status: 401 });
    await expect(sendMail(rc({ ...base, 'mail.provider': 'resend', 'mail.resend_key': 'K' }), quiet, mail)).rejects.toThrow('HTTP 401');
    answer = () => Response.json({ ErrorCode: 300, Message: 'Invalid sender' });
    await expect(sendMail(rc({ ...base, 'mail.provider': 'postmark', 'mail.postmark_token': 'K' }), quiet, mail)).rejects.toThrow('Invalid sender');
    await expect(sendMail(rc({ 'mail.provider': 'resend' }), quiet, mail)).rejects.toThrow('From address');
  });
});

describe('platform settings and email password reset', () => {
  const owner = ownerDb();
  beforeAll(async () => { await getApp(); });
  afterAll(async () => {
    await owner.sql`delete from platform_settings where key like 'mail.%' or key like 'sms.fortius%' or key = 'sms.provider'`;
    await owner.close();
    await closeApp();
  });

  it('saves provider keys encrypted and tests them', async () => {
    const platform = await login('admin@ethersoftex.org');
    const put = (values: Record<string, string>) => call(platform, 'PUT', '/api/platform/integrations', { values });
    expect((await put({ 'mail.from': 'not-an-email' })).status).toBe(400);
    expect((await put({ 'sms.otp_template': 'no variable here' })).status).toBe(400);
    const saved = await put({ 'sms.provider': 'smsfortius', 'sms.fortius_user': 'u', 'sms.fortius_password': 'very-secret-pass', 'sms.fortius_sender': 'ESOFTX' });
    expect(saved.status).toBe(200);
    expect(saved.raw).not.toContain('very-secret-pass');
    expect(saved.body.find((f: any) => f.key === 'sms.fortius_password').showWhen).toEqual({ key: 'sms.provider', in: ['smsfortius'] });
    expect((await call(platform, 'POST', '/api/platform/integrations/test', { target: 'sms', phone: '9876500001' })).status).toBe(200);
    expect(sent[0]!.url).toContain('smsfortius.net');
    expect((await call(platform, 'POST', '/api/platform/integrations/test', { target: 'mail', email: 'a@example.com' })).status).toBe(400);
  });

  it('resets a password with a code sent by email', async () => {
    await owner.sql`delete from otp_codes`;
    await owner.sql`delete from outbox where status = 'pending'`;
    const email = 'accounts@kvp.school';
    const ask = await call(null, 'POST', '/api/auth/password/email-code', { email });
    expect(ask.status).toBe(200);
    const code = ask.body.devCode as string;
    expect((await call(null, 'POST', '/api/auth/password/email-code', { email: 'nobody@example.com' })).body.devCode).toBeUndefined();
    const [job] = await owner.sql<{ payload: any }[]>`select payload from outbox where kind = 'mail.otp' order by id desc limit 1`;
    expect(job!.payload).toMatchObject({ to: email });
    expect(job!.payload.text).toContain(code);
    expect(job!.payload.html).toContain(code);
    await worker(await getApp()).tick();

    const wrong = code === '000000' ? '111111' : '000000';
    expect((await call(null, 'POST', '/api/auth/password/reset-email', { email, code: wrong, next: 'NewPass@123' })).status).toBe(401);
    expect((await call(null, 'POST', '/api/auth/password/reset-email', { email, code, next: 'NewPass@123' })).status).toBe(200);
    expect((await call(null, 'POST', '/api/auth/login', { identifier: email, password: 'NewPass@123' })).status).toBe(200);
    expect((await call(null, 'POST', '/api/auth/password/reset-email', { email, code, next: 'Another@123' })).status).toBe(401);
    await owner.sql`update users set password_hash = (select password_hash from users where email = 'admin@kvp.school') where email = ${email}`;
    expect(await login(email, PASSWORD)).toBeTruthy();
  });

  it('does not reset a platform admin by email', async () => {
    await owner.sql`delete from otp_codes`;
    const code = (await call(null, 'POST', '/api/auth/password/email-code', { email: 'admin@ethersoftex.org' })).body.devCode;
    expect((await call(null, 'POST', '/api/auth/password/reset-email', { email: 'admin@ethersoftex.org', code, next: 'NewPass@123' })).status).toBe(403);
  });
});
