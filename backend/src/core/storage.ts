import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AwsClient } from 'aws4fetch';
import type { Runtime } from '../modules/integrations/integrations.service.js';

/**
 * Where uploaded pictures are kept, as chosen on the Integrations screen:
 * the database (default), a folder on the server, S3-compatible storage (Amazon S3,
 * Cloudflare R2, DigitalOcean Spaces, Wasabi, Backblaze B2, Google Cloud Storage,
 * Supabase, MinIO), Cloudinary, or Azure Blob storage. Every picture remembers
 * where it was put, so changing the choice does not lose the old ones.
 * Pictures are always sent to browsers by the API itself, so buckets stay private.
 */
export type Storage = 'db' | 'disk' | 's3' | 'cloudinary' | 'azure';

export const storageOf = (rc: Runtime) => (rc.keys['storage.provider'] ?? 'db') as Storage;

const need = (rc: Runtime, ...names: string[]) => {
  const missing = names.filter((n) => !rc.keys[n]);
  if (missing.length) throw new Error(`Storage is not set up (${missing.join(', ')}).`);
  return names.map((n) => rc.keys[n]!);
};
const timeout = () => AbortSignal.timeout(30_000);
const check = async (res: Response, what: string) => {
  if (!res.ok) throw new Error(`Storage could not ${what} the picture: HTTP ${res.status}`);
  return res;
};

function s3(rc: Runtime, key: string) {
  const [bucket, id, secret] = need(rc, 'storage.s3_bucket', 'storage.s3_key', 'storage.s3_secret');
  const region = rc.keys['storage.s3_region'] ?? 'auto';
  const endpoint = (rc.keys['storage.s3_endpoint'] ?? `https://s3.${region === 'auto' ? 'ap-south-1' : region}.amazonaws.com`).replace(/\/$/, '');
  const client = new AwsClient({ accessKeyId: id!, secretAccessKey: secret!, region, service: 's3', retries: 1 });
  return { client, url: `${endpoint}/${bucket}/${key}` };
}

function azure(rc: Runtime, key: string) {
  const [sas] = need(rc, 'storage.azure_sas_url');
  const url = new URL(sas!);
  url.pathname = `${url.pathname.replace(/\/$/, '')}/${key}`;
  return url.toString();
}

/** Cloudinary names a picture without its extension. */
const publicId = (key: string) => `vidyaos/${key.replace(/\.[a-z]+$/, '')}`;
const sign = (params: Record<string, string>, secret: string) =>
  createHash('sha1').update(Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&') + secret).digest('hex');

async function cloudinary(rc: Runtime, action: 'upload' | 'destroy', params: Record<string, string>, file?: Blob) {
  const [cloud, key, secret] = need(rc, 'storage.cloudinary_cloud', 'storage.cloudinary_key', 'storage.cloudinary_secret');
  const signed = { ...params, timestamp: String(Math.floor(Date.now() / 1000)) };
  const form = new FormData();
  for (const [k, v] of Object.entries(signed)) form.set(k, v);
  form.set('api_key', key!);
  form.set('signature', sign(signed, secret!));
  if (file) form.set('file', file);
  return check(await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud!)}/image/${action}`, { method: 'POST', body: form, signal: timeout() }), action === 'upload' ? 'save' : 'remove');
}

const onDisk = (rc: Runtime, key: string) => path.join(path.resolve(rc.STORAGE_DIR), key);

export async function putObject(rc: Runtime, storage: Exclude<Storage, 'db'>, key: string, data: Buffer, mime: string) {
  if (storage === 'disk') {
    await mkdir(path.dirname(onDisk(rc, key)), { recursive: true });
    await writeFile(onDisk(rc, key), data);
  } else if (storage === 's3') {
    const { client, url } = s3(rc, key);
    await check(await client.fetch(url, { method: 'PUT', body: new Uint8Array(data), headers: { 'content-type': mime }, signal: timeout() }), 'save');
  } else if (storage === 'azure') {
    await check(await fetch(azure(rc, key), { method: 'PUT', body: new Uint8Array(data), headers: { 'content-type': mime, 'x-ms-blob-type': 'BlockBlob' }, signal: timeout() }), 'save');
  } else {
    await cloudinary(rc, 'upload', { public_id: publicId(key), overwrite: 'true' }, new Blob([new Uint8Array(data)], { type: mime }));
  }
}

export async function getObject(rc: Runtime, storage: Exclude<Storage, 'db'>, key: string): Promise<Buffer> {
  if (storage === 'disk') return readFile(onDisk(rc, key));
  let res: Response;
  if (storage === 's3') {
    const { client, url } = s3(rc, key);
    res = await client.fetch(url, { signal: timeout() });
  } else if (storage === 'azure') {
    res = await fetch(azure(rc, key), { signal: timeout() });
  } else {
    const [cloud] = need(rc, 'storage.cloudinary_cloud');
    const ext = key.endsWith('.jpg') ? 'jpg' : 'png';
    res = await fetch(`https://res.cloudinary.com/${encodeURIComponent(cloud!)}/image/upload/${publicId(key)}.${ext}`, { signal: timeout() });
  }
  return Buffer.from(await (await check(res, 'read')).arrayBuffer());
}

export async function removeObject(rc: Runtime, storage: Exclude<Storage, 'db'>, key: string) {
  if (storage === 'disk') return rm(onDisk(rc, key), { force: true });
  if (storage === 's3') {
    const { client, url } = s3(rc, key);
    await check(await client.fetch(url, { method: 'DELETE', signal: timeout() }), 'remove');
  } else if (storage === 'azure') {
    await check(await fetch(azure(rc, key), { method: 'DELETE', signal: timeout() }), 'remove');
  } else await cloudinary(rc, 'destroy', { public_id: publicId(key) });
}

/** Writes, reads back and removes a tiny file: proves the settings work. */
export async function testStorage(rc: Runtime) {
  const storage = storageOf(rc);
  if (storage === 'db') return 'Pictures are kept in the database; there is nothing to test.';
  // A real 1×1 PNG, since image services refuse other content.
  const data = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
  const key = `test/check-${Date.now()}.png`;
  await putObject(rc, storage, key, data, 'image/png');
  const back = await getObject(rc, storage, key);
  await removeObject(rc, storage, key);
  if (!back.length) throw new Error('The picture came back empty.');
  return 'Saved, read back and removed a test picture.';
}
