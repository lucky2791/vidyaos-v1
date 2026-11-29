import { expect, test } from '@playwright/test';
import { loginParent, loginWithPassword, trackErrors } from './helpers';

test('principal approves a leave from the dashboard', async ({ page, browser }, info) => {
  const errors = trackErrors(page);
  const day = new Date(Date.now() + (info.project.name === 'desktop' ? 1 : 2) * 86_400_000).toISOString().slice(0, 10);
  const reason = `Dashboard approval (${info.project.name})`;

  const context = await browser.newContext({ ...info.project.use });
  const parent = await context.newPage();
  await loginParent(parent);
  await parent.goto('/leaves');
  await parent.getByRole('button', { name: /Ananya/ }).click();
  await parent.getByRole('button', { name: 'Apply for leave' }).first().click();
  await parent.getByLabel('First day').fill(day);
  await parent.getByLabel('Last day').fill(day);
  await parent.getByLabel('Reason').fill(reason);
  await parent.getByRole('button', { name: 'Send request' }).click();
  await expect(parent.getByText(reason)).toBeVisible();
  await context.close();

  await loginWithPassword(page, 'principal@kvp.school');
  const row = page.locator('.m-item', { hasText: reason });
  await expect(page.getByRole('heading', { name: 'Waiting for you' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('approvals.png') });
  await row.getByRole('button', { name: 'Approve' }).click();
  await expect(row).toHaveCount(0);
  expect(errors).toEqual([]);
});
