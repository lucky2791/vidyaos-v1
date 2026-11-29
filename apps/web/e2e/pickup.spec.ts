import { expect, test } from '@playwright/test';
import { loginParent, loginWithPassword, trackErrors } from './helpers';

test('parent makes a pickup pass and staff hands over', async ({ page, browser }, info) => {
  const errors = trackErrors(page);
  const person = `Uncle ${info.project.name}`;
  await loginParent(page);
  await page.goto('/pickup');
  // Each project uses its own child so the daily limit is not shared.
  await page.getByRole('button', { name: info.project.name === 'desktop' ? /Aarav/ : /Ananya/ }).click();
  await page.getByRole('button', { name: 'New pass' }).click();
  await page.getByLabel('Who will collect').fill(person);
  await page.getByLabel('Relation').fill('Uncle');
  await page.getByRole('button', { name: 'Create pass' }).click();
  const img = page.getByRole('img', { name: /QR code for pickup code/ }).first();
  await expect(img).toBeVisible();
  const code = (await img.getAttribute('alt'))!.slice(-6);
  await page.screenshot({ path: info.outputPath('parent-pass.png') });

  const context = await browser.newContext({ ...info.project.use });
  const staff = await context.newPage();
  await loginWithPassword(staff, 'admin@kvp.school');
  await staff.goto(`/pickup?code=${code}`);
  await expect(staff.getByText(person).first()).toBeVisible();
  await staff.getByRole('button', { name: 'Hand over' }).click();
  await expect(staff.getByText(/Already used/)).toBeVisible();
  await context.close();

  await page.reload();
  await expect(page.getByText(/Used at/).first()).toBeVisible();
  expect(errors).toEqual([]);
});
