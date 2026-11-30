import { createHash } from 'node:crypto';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getObject, putObject, removeObject } from '../src/core/storage.js';
import { answerQuestion, draftCircular } from '../src/modules/ai/ai.service.js';
import type { Runtime } from '../src/modules/integrations/integrations.service.js';
import { call, closeApp, config, getApp, login, ownerDb } from './helpers.js';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';
const data = Buffer.from(PNG, 'base64');
const rc = (keys: Record<string, string>, extra: Partial<Runtime> = {}) => ({ ...config, ...extra, keys }) as unknown as Runtime;

// Nothing leaves this computer.
const sent: { url: string; method: string; headers: Headers; body: unknown }[] = [];
let answer: () => Response = () => new Response(data);
const capture = () => vi.stubGlobal('fetch', vi.fn(async (input: any, init: RequestInit = {}) => {
  const req = input instanceof Request ? input : null;
  sent.push({ url: req ? req.url : String(input), method: req?.method ?? init.method ?? 'GET', headers: req?.headers ?? new Headers(init.headers as any), body: init.body });
  return answer();
}));
afterEach(() => { vi.unstubAllGlobals(); sent.length = 0; answer = () => new Response(data); });

describe('picture storage', () => {
  it('S3-compatible: signs requests to the bucket', async () => {
    capture();
    const settings = rc({ 'storage.s3_endpoint': 'https://acc.r2.cloudflarestorage.com/', 'storage.s3_region': 'auto', 'storage.s3_bucket': 'pics', 'storage.s3_key': 'AK', 'storage.s3_secret': 'SK' });
    await putObject(settings, 's3', 'logos/a.png', data, 'image/png');
    expect([sent[0]!.method, sent[0]!.url]).toEqual(['PUT', 'https://acc.r2.cloudflarestorage.com/pics/logos/a.png']);
    expect(sent[0]!.headers.get('authorization')).toContain('AWS4-HMAC-SHA256 Credential=AK/');
    expect(await getObject(settings, 's3', 'logos/a.png')).toEqual(data);
  });

  it('Azure and Cloudinary use their own forms', async () => {
    capture();
    await putObject(rc({ 'storage.azure_sas_url': 'https://acc.blob.core.windows.net/box?sv=1&sig=abc' }), 'azure', 'logos/a.png', data, 'image/png');
    expect(sent[0]!.url).toBe('https://acc.blob.core.windows.net/box/logos/a.png?sv=1&sig=abc');
    expect(sent[0]!.headers.get('x-ms-blob-type')).toBe('BlockBlob');
    sent.length = 0;
    await putObject(rc({ 'storage.cloudinary_cloud': 'demo', 'storage.cloudinary_key': '123', 'storage.cloudinary_secret': 'shh' }), 'cloudinary', 'logos/a.png', data, 'image/png');
    expect(sent[0]!.url).toBe('https://api.cloudinary.com/v1_1/demo/image/upload');
    const form = sent[0]!.body as FormData;
    const signed = `overwrite=true&public_id=${form.get('public_id')}&timestamp=${form.get('timestamp')}shh`;
    expect(form.get('signature')).toBe(createHash('sha1').update(signed).digest('hex'));
    expect(form.get('public_id')).toBe('vidyaos/logos/a');
  });

  it('reports a refusal and a missing setting', async () => {
    capture();
    answer = () => new Response('no', { status: 403 });
    await expect(getObject(rc({ 'storage.azure_sas_url': 'https://x.example/c?s=1' }), 'azure', 'a.png')).rejects.toThrow('HTTP 403');
    await expect(removeObject(rc({}), 's3', 'a.png')).rejects.toThrow('not set up');
  });
});

describe('a logo kept outside the database', () => {
  const owner = ownerDb();
  let dir = '';
  let saved: string | undefined;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'pics-'));
    const app = await getApp();
    saved = app.deps.config.STORAGE_DIR;
    app.deps.config.STORAGE_DIR = dir;
  });
  afterAll(async () => {
    (await getApp()).deps.config.STORAGE_DIR = saved!;
    await owner.sql`delete from platform_settings where key like 'storage.%' or key like 'ai.%'`;
    await owner.sql`delete from school_logos`;
    await owner.close();
    await closeApp();
  });

  it('goes to the server folder, is shown and printed from there, and is removed', async () => {
    const platform = await login('admin@ethersoftex.org');
    const admin = await login('admin@kvp.school');
    expect((await call(platform, 'PUT', '/api/platform/integrations', { values: { 'storage.provider': 'disk' } })).status).toBe(200);
    expect((await call(platform, 'POST', '/api/platform/integrations/test', { target: 'storage' })).body.message).toContain('test picture');
    expect((await call(admin, 'PUT', '/api/school/logo', { dataUrl: `data:image/png;base64,${PNG}` })).status).toBe(200);
    const [row] = await owner.sql<{ storage: string; data: Buffer | null; objectKey: string }[]>`select storage, data, object_key from school_logos`;
    expect([row!.storage, row!.data]).toEqual(['disk', null]);
    expect(await readdir(path.join(dir, 'logos'))).toHaveLength(1);
    expect((await call(admin, 'GET', '/api/school/logo')).body.logo).toBe(`data:image/png;base64,${PNG}`);
    const [pay] = await owner.sql<{ id: string }[]>`select p.id from payments p join schools s on s.id = p.school_id where s.name like 'Kashi%' limit 1`;
    const pdf = await (await getApp()).inject({ method: 'GET', url: `/api/fees/payments/${pay!.id}/receipt.pdf`, headers: { authorization: `Bearer ${admin}` } });
    expect(pdf.rawPayload.includes('/Subtype /Image')).toBe(true);
    // Switching the choice later does not lose it.
    await call(platform, 'PUT', '/api/platform/integrations', { values: { 'storage.provider': 'db' } });
    expect((await call(admin, 'GET', '/api/school/logo')).body.logo).toBeTruthy();
    await call(admin, 'DELETE', '/api/school/logo');
    expect(await readdir(path.join(dir, 'logos'))).toHaveLength(0);
  });
});

describe('other AI providers', () => {
  const settings = (provider: string, extra: Record<string, string> = {}) => rc(extra, { AI_PROVIDER: provider, AI_API_KEY: 'k', AI_MODEL: 'some-model' });
  const reply = (content: string) => () => Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });

  it('uses each provider\'s address and name for the answer length', async () => {
    capture();
    answer = reply('There are 10 pupils.');
    expect(await answerQuestion(settings('openai'), { question: 'How many?', summary: { pupils: 10 } })).toBe('There are 10 pupils.');
    expect(sent[0]!.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(sent[0]!.headers.get('authorization')).toBe('Bearer k');
    expect(JSON.parse(String(sent[0]!.body))).toMatchObject({ model: 'some-model', max_completion_tokens: 2000 });
    sent.length = 0;
    await answerQuestion(settings('mistral'), { question: 'q', summary: {} });
    expect(JSON.parse(String(sent[0]!.body))).toHaveProperty('max_tokens');
    sent.length = 0;
    await answerQuestion(settings('custom', { 'ai.custom_url': 'https://llm.example/v1/' }), { question: 'q', summary: {} });
    expect(sent[0]!.url).toBe('https://llm.example/v1/chat/completions');
  });

  it('reads a circular from a wrapped JSON answer, and explains refusals', async () => {
    capture();
    answer = reply('```json\n{"title":"Holiday","body":"School is closed."}\n```');
    expect(await draftCircular(settings('gemini'), { schoolName: 'X', instruction: 'holiday', language: 'english' })).toEqual({ title: 'Holiday', body: 'School is closed.' });
    answer = () => new Response('no', { status: 401 });
    await expect(answerQuestion(settings('groq'), { question: 'q', summary: {} })).rejects.toThrow('rejected the API key');
  });
});
