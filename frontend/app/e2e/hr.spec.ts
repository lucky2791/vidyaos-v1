import { expect, test } from '@playwright/test';
import { loginWithPassword, trackErrors } from './helpers';

test('teacher asks for leave, admin approves and marks staff attendance', async ({ page, browser }, info) => {
  const errors = trackErrors(page);
  const day = new Date(Date.now() + (info.project.name === 'desktop' ? 12 : 15) * 86_400_000).toISOString().slice(0, 10);
  const reason = `Family function (${info.project.name})`;

  await loginWithPassword(page, 'teacher@kvp.school');
  await page.goto('/hr');
  await page.getByRole('button', { name: 'Apply for leave' }).click();
  await page.getByLabel('First day').fill(day);
  await page.getByLabel('Last day').fill(day);
  await page.getByLabel('Reason').fill(reason);
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText(reason)).toBeVisible();

  const context = await browser.newContext({ ...info.project.use });
  const admin = await context.newPage();
  await loginWithPassword(admin, 'admin@kvp.school');
  await admin.goto('/hr');
  await admin.getByRole('tab', { name: 'Requests' }).click();
  const row = admin.locator('.m-item', { hasText: reason });
  await row.getByRole('button', { name: 'Approve' }).click();
  await expect(row.getByText('approved', { exact: true })).toBeVisible();
  await admin.getByRole('tab', { name: 'Attendance' }).click();
  await admin.getByRole('group', { name: 'Attendance for Ms. Priya Verma' }).getByRole('button', { name: 'Late' }).click();
  await admin.getByRole('button', { name: /^Save/ }).click();
  await expect(admin.getByText('Staff attendance saved')).toBeVisible();
  await admin.screenshot({ path: info.outputPath('staff-attendance.png') });
  await context.close();
  expect(errors).toEqual([]);
});
