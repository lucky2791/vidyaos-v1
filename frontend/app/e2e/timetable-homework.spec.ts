import { expect, test } from '@playwright/test';
import { isMobile, loginParent, loginWithPassword, trackErrors } from './helpers';

test('teacher gives homework and the parent sees it', async ({ page, browser }, info) => {
  const errors = trackErrors(page);
  const title = `Revise tables (${info.project.name})`;
  // The demo parent's first child is in Class 5; the admin can give homework to any section.
  await loginWithPassword(page, 'admin@kvp.school');
  await page.goto('/homework');
  await page.getByRole('button', { name: 'Give homework' }).first().click();
  await page.getByLabel('Class').selectOption({ label: 'Class 5-A' });
  await page.getByLabel('Subject').fill('Mathematics');
  await page.getByLabel('Title').fill(title);
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  await page.getByLabel('Due date').fill(tomorrow);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(title)).toBeVisible();

  const context = await browser.newContext({ ...info.project.use });
  const parent = await context.newPage();
  await loginParent(parent);
  await parent.goto('/homework?child=');
  await parent.getByRole('button', { name: /Aarav/ }).click();
  await expect(parent.getByText(title)).toBeVisible();
  await parent.screenshot({ path: info.outputPath('parent-homework.png') });
  await parent.goto('/timetable');
  await expect(parent.getByText('Lunch break').first()).toBeVisible();
  await parent.screenshot({ path: info.outputPath('parent-timetable.png') });
  await context.close();
  expect(errors).toEqual([]);
});

test('admin edits a timetable slot', async ({ page }, info) => {
  const errors = trackErrors(page);
  await loginWithPassword(page, 'admin@kvp.school');
  await page.goto('/timetable');
  const slot = isMobile(page)
    ? page.locator('.m-list button.m-item').first()
    : page.getByRole('button', { name: 'Edit Mon Period 1', exact: true });
  await slot.click();
  const subject = `Library ${info.project.name}`;
  await page.getByLabel('Subject').fill(subject);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText(subject)).toBeVisible();
  await page.screenshot({ path: info.outputPath('admin-timetable.png') });
  expect(errors).toEqual([]);
});
