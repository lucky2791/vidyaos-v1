import { expect, test } from '@playwright/test';
import { isMobile, loginWithPassword, trackErrors } from './helpers';

test.describe('PWA', () => {
  test('manifest is installable (name, icons incl. maskable, standalone)', async ({ request }) => {
    const res = await request.get('/manifest.webmanifest');
    expect(res.ok()).toBe(true);
    const m = await res.json();
    expect(m.display).toBe('standalone');
    expect(m.start_url).toBeTruthy();
    expect(m.icons.some((i: any) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);
    expect(m.icons.some((i: any) => i.sizes === '192x192')).toBe(true);
    for (const i of m.icons) expect((await request.get(i.src)).ok()).toBe(true);
    for (const s of m.screenshots ?? []) expect((await request.get(s.src)).ok()).toBe(true);
    const html = await (await request.get('/')).text();
    expect(html).toContain('apple-touch-icon');
    expect(html).toContain('apple-touch-startup-image');
  });

  test('service worker takes control and the app opens offline with cached data', async ({ page, context }) => {
    test.skip(test.info().project.name !== 'desktop', 'one browser is enough for the offline check');
    await loginWithPassword(page, 'admin@kvp.school');
    await expect(page.getByText('Active students')).toBeVisible();
    await page.waitForTimeout(1000);
    await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === 'activated');
    await page.reload(); // now controlled by the service worker
    await expect(page.getByText('Active students')).toBeVisible();
    await page.goto('/students');
    await expect(page.locator('tbody tr').first()).toBeVisible();
    await page.waitForTimeout(2000); // let the query cache persist to IndexedDB

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText(/Offline — showing saved data/)).toBeVisible();
    await expect(page.locator('tbody tr').first()).toBeVisible();
    await page.goto('/home');
    await expect(page.getByText('Active students')).toBeVisible();
    await context.setOffline(false);
  });

  test('every screen renders on this device without errors or sideways scrolling', async ({ page }) => {
    const errors = trackErrors(page);
    await loginWithPassword(page, 'admin@kvp.school');
    await expect(page.getByRole('heading', { name: /Rajiv/ })).toBeVisible();
    const routes = ['/', '/students', '/attendance', '/fees', '/fees/payments', '/fees/structure', '/timetable', '/homework', '/leaves', '/exams', '/messages', '/hr', '/pickup', '/circulars', '/reports', '/reports?tab=collection',
      '/staff', '/staff?tab=roles', '/academics', '/academics?tab=holidays', '/settings', '/settings?tab=profile', '/audit', '/notifications', '/account', '/more'];
    for (const r of routes) {
      await page.goto(r);
      await expect(page.locator('h1').first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      if (isMobile(page)) {
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `horizontal overflow on ${r}`).toBeLessThanOrEqual(1);
      }
    }
    expect(errors).toEqual([]);
  });
});
