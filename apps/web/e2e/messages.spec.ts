import { expect, test } from '@playwright/test';
import { loginParent, loginWithPassword, trackErrors } from './helpers';

test('parent writes and the school replies', async ({ page, browser }, info) => {
  const errors = trackErrors(page);
  const question = `Is the school open on Saturday? (${info.project.name})`;
  const answer = `Yes, it is. (${info.project.name})`;

  await loginParent(page);
  await page.goto('/messages');
  await page.getByRole('button', { name: /Aarav/ }).click();
  await page.getByLabel('Message').fill(question);
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText(question)).toBeVisible();

  const context = await browser.newContext({ ...info.project.use });
  const admin = await context.newPage();
  await loginWithPassword(admin, 'admin@kvp.school');
  await admin.goto('/messages');
  await admin.getByRole('link', { name: /Aarav Maurya/ }).click();
  await expect(admin.getByText(question)).toBeVisible();
  await admin.getByLabel('Message').fill(answer);
  await admin.getByRole('button', { name: 'Send' }).click();
  await expect(admin.getByText(answer)).toBeVisible();
  await context.close();

  await page.reload();
  await expect(page.getByText(answer)).toBeVisible();
  await page.screenshot({ path: info.outputPath('parent-chat.png') });
  expect(errors).toEqual([]);
});
