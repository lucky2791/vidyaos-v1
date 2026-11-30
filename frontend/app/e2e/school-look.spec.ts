import { expect, test } from '@playwright/test';
import { PASSWORD, loginWithPassword, trackErrors } from './helpers';

// 1×1 red PNG.
const LOGO = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');

test('a school sets its logo and colour and creates its own web address', async ({ page, browser }, info) => {
  test.skip(info.project.name !== 'desktop', 'changes the shared school');
  const errors = trackErrors(page);
  await loginWithPassword(page, 'admin@kvp.school');
  await page.goto('/settings?tab=profile');
  await page.getByLabel('Logo file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: LOGO });
  await expect(page.getByAltText('School logo')).toBeVisible();
  await expect(page.locator('.sb-brand img.school-mark')).toBeVisible();
  await expect(page.locator('.sb-brand .t')).toContainText('Kashi');

  await page.getByLabel('Short name').fill('kvp-e2e');
  await page.getByRole('button', { name: 'Create address' }).click();
  await expect(page.getByRole('link', { name: 'http://kvp-e2e.localhost:4273' })).toBeVisible();

  // The school's own address shows its sign-in page, not the platform's.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto('http://kvp-e2e.localhost:4273/login');
  await expect(visitor.locator('.auth-school .n')).toContainText('Kashi');
  await expect(visitor.locator('.auth-school img')).toBeVisible();
  await visitor.getByLabel('Email or mobile number').fill('teacher@kvp.school');
  await visitor.getByLabel('Password').fill(PASSWORD);
  await visitor.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(visitor.locator('.sb-brand .t')).toContainText('Kashi');
  await visitor.context().close();

  // Put the shared school back as it was.
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Remove' });
  await page.locator('.card', { hasText: 'web address' }).getByRole('button', { name: 'Remove' }).click();
  await confirm.click();
  await expect(page.getByRole('button', { name: 'Create address' })).toBeVisible();
  await page.locator('.card', { hasText: 'Logo and colour' }).getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByText('No logo')).toBeVisible();
  expect(errors).toEqual([]);
});
