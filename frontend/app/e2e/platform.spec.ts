import { expect, test } from '@playwright/test';
import { isMobile, loginWithPassword, trackErrors } from './helpers';

const noSideScroll = async (page: import('@playwright/test').Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

test('platform console: every screen opens, a school can be inspected, suspend asks first', async ({ page }, info) => {
  const errors = trackErrors(page);
  await loginWithPassword(page, 'admin@ethersoftex.org');
  for (const [path, heading] of [['/overview', 'Platform overview'], ['/website', 'Website'], ['/plans', 'Plans & sales'], ['/billing', 'Usage & billing'], ['/announcements', 'Announcements'], ['/admins', 'Platform admins'], ['/platform-audit', 'Platform audit log'], ['/health', 'System health']] as const) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: heading, level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await noSideScroll(page);
    if (path === '/overview') await page.screenshot({ path: info.outputPath('overview.png'), fullPage: true });
  }

  await page.goto('/');
  if (!isMobile(page)) {
    await page.getByRole('button', { name: 'Suspend' }).first().click();
    await expect(page.getByRole('dialog')).toContainText('can sign in');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'Suspend' })).toHaveCount(2);
  }
  await page.getByText('Gomti Valley Convent School').first().click();
  await expect(page.getByText('School administrators')).toBeVisible();
  await expect(page.getByText(/admin@gvc\.school/)).toBeVisible();
  await noSideScroll(page);
  await page.screenshot({ path: info.outputPath('school.png'), fullPage: true });
  expect(errors).toEqual([]);
});
