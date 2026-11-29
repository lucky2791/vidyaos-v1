import { expect, test } from '@playwright/test';
import { loginParent, loginWithPassword, trackErrors } from './helpers';

test('parent applies for leave and the school approves it', async ({ page, browser }, info) => {
  const errors = trackErrors(page);
  // Each project uses its own day so the requests do not overlap.
  const day = new Date(Date.now() + (info.project.name === 'desktop' ? 5 : 8) * 86_400_000).toISOString().slice(0, 10);
  const reason = `Out of station (${info.project.name})`;

  await loginParent(page);
  await page.goto('/leaves');
  await page.getByRole('button', { name: 'Apply for leave' }).first().click();
  await page.getByLabel('First day').fill(day);
  await page.getByLabel('Last day').fill(day);
  await page.getByLabel('Reason').fill(reason);
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText(reason)).toBeVisible();

  const context = await browser.newContext({ ...info.project.use });
  const admin = await context.newPage();
  await loginWithPassword(admin, 'admin@kvp.school');
  await admin.goto('/leaves');
  const row = admin.locator('.m-item', { hasText: reason });
  await row.getByRole('button', { name: 'Approve' }).click();
  await expect(row).toHaveCount(0); // left the pending list
  await admin.screenshot({ path: info.outputPath('staff-leaves.png') });
  await context.close();

  await page.reload();
  await expect(page.locator('.m-item', { hasText: reason }).getByText('approved', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('parent-leave.png') });
  expect(errors).toEqual([]);
});
