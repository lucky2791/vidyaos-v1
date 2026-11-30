import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { APP_CSP } from '../src/core/csp.js';
import { config } from './helpers.js';

const front = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/app/csp.ts');

describe('content security policy', () => {
  it.skipIf(!existsSync(front))('is the same where the preview server serves the app', async () => {
    const mod = await import(/* @vite-ignore */ front);
    expect(mod.APP_CSP).toEqual(APP_CSP);
  });

  it('is sent with the app on a production server', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'web-'));
    writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>x</title>');
    const app = await buildApp({ ...config, NODE_ENV: 'production', SERVE_WEB_DIST: dir }, { logger: false });
    await app.ready();
    const header = String((await app.inject({ method: 'GET', url: '/home' })).headers['content-security-policy']);
    expect(header).toContain("script-src 'self' https://checkout.razorpay.com https://sdk.cashfree.com");
    expect(header).toContain("object-src 'none'");
    expect(header).not.toContain("script-src 'self' 'unsafe-inline'");
    await app.close();
  });
});
