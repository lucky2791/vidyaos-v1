import { expect, test } from '@playwright/test';
import { loginWithPassword, trackErrors } from './helpers';

test('platform admin saves a key and it is shown only masked', async ({ page }, info) => {
  const errors = trackErrors(page);
  await loginWithPassword(page, 'admin@ethersoftex.org');
  await page.goto('/integrations');
  const card = page.locator('section.card', { has: page.getByRole('heading', { name: /Razorpay/ }) });
  await card.getByLabel('Key ID').fill('rzp_test_e2e');
  await card.getByLabel('Key secret', { exact: true }).fill('e2esecretvalue9876');
  await card.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(card.getByText('saved here')).toBeVisible();
  await expect(card.getByLabel('Key secret', { exact: true })).toHaveValue('');
  await expect(card.getByLabel('Key secret', { exact: true })).toHaveAttribute('placeholder', /9876/);
  await page.screenshot({ path: info.outputPath('integrations.png'), fullPage: true });
  await card.getByRole('button', { name: 'Remove saved' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
  await expect(card.getByText('saved here')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('platform admin sees system health', async ({ page }, info) => {
  const errors = trackErrors(page);
  await loginWithPassword(page, 'admin@ethersoftex.org');
  await page.goto('/health');
  await expect(page.getByText('Waiting jobs')).toBeVisible();
  await expect(page.getByText('Last backup')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath('health.png'), fullPage: true });
  expect(errors).toEqual([]);
});
