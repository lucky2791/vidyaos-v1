import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { call, closeApp, config, getApp, login, ownerDb, parentLogin } from './helpers.js';

describe('system health for the platform admin', () => {
  let platform: string, admin: string, parent: string;
  const dir = mkdtempSync(path.join(tmpdir(), 'vidyaos-backup-'));

  beforeAll(async () => {
    config.BACKUP_DIR = dir;
    platform = await login('admin@ethersoftex.org');
    admin = await login('admin@kvp.school');
    parent = await parentLogin();
  });
  afterAll(async () => {
    delete config.BACKUP_DIR;
    rmSync(dir, { recursive: true, force: true });
    await closeApp();
  });

  it('is for the platform admin only', async () => {
    for (const token of [admin, parent]) {
      expect((await call(token, 'GET', '/api/platform/health')).status).toBe(403);
      expect((await call(token, 'POST', '/api/platform/health/retry-jobs')).status).toBe(403);
    }
    expect((await call(null, 'GET', '/api/platform/health')).status).toBe(401);
  });

  it('reports the last backup, failed jobs without their contents, and retries them', async () => {
    expect((await call(platform, 'GET', '/api/platform/health')).body.backup).toBeNull();
    writeFileSync(path.join(dir, 'vidyaos-20260101-000000.dump'), 'x'.repeat(2048));
    writeFileSync(path.join(dir, 'half-written.dump.part'), 'x');

    const db = ownerDb();
    await db.system(async (tx) => {
      await tx`insert into outbox (kind, payload, status, attempts, last_error) values
        ('notify', ${tx.json({ body: 'private words' })}, 'failed', 5, 'push service refused'),
        ('sms.otp', ${tx.json({ phone: '+919800000000' })}, 'failed', 5, 'sms down')`;
    });
    const res = await call(platform, 'GET', '/api/platform/health');
    expect(res.body.backup).toMatchObject({ name: 'vidyaos-20260101-000000.dump', sizeKb: 2, count: 1 });
    expect(res.body.jobs.failed).toBeGreaterThanOrEqual(2);
    expect(res.raw).toContain('push service refused');
    expect(res.raw).not.toContain('private words');
    expect(res.raw).not.toContain('9800000000');

    expect((await call(platform, 'POST', '/api/platform/health/retry-jobs')).body.retried).toBeGreaterThanOrEqual(1);
    const after = await db.system((tx) => tx<{ kind: string; status: string }[]>`select kind, status from outbox where last_error in ('push service refused', 'sms down') order by kind`);
    expect(after).toEqual([{ kind: 'notify', status: 'pending' }, { kind: 'sms.otp', status: 'failed' }]);
    await db.system((tx) => tx`delete from outbox where last_error in ('push service refused', 'sms down')`);
    await db.close();
  });

  it('keeps recent unexpected errors, first line only', async () => {
    const app = await getApp();
    app.deps.errors.add('GET', '/api/x', new Error('boom\nrow: secret value'));
    const res = await call(platform, 'GET', '/api/platform/health');
    expect(res.body.errors[0]).toMatchObject({ method: 'GET', route: '/api/x', message: 'boom' });
    expect(res.raw).not.toContain('secret value');
  });
});
