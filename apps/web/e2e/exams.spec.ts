import { expect, test } from '@playwright/test';
import { loginParent, loginWithPassword, trackErrors } from './helpers';

test('school enters marks, publishes and the parent sees the result', async ({ page, browser }, info) => {
  const errors = trackErrors(page);
  const name = `Unit Test ${info.project.name}`;
  await loginWithPassword(page, 'admin@kvp.school');
  await page.goto('/exams');
  await page.getByRole('button', { name: 'New exam' }).click();
  await page.getByLabel('Exam name').fill(name);
  await page.getByRole('button', { name: 'Create' }).click();
  await page.getByRole('button', { name: 'Add subjects' }).click();
  await page.getByRole('button', { name: 'Class 5', exact: true }).click();
  await page.getByLabel('Subjects (comma separated)').fill('Mathematics');
  await page.getByLabel('Maximum marks').fill('20');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('link', { name: /Mathematics/ }).click();

  const input = page.getByLabel(/^Marks for Aarav Maurya/);
  await input.fill('25');
  await expect(page.getByRole('button', { name: 'Save marks' })).toBeDisabled();
  await input.fill('19.5');
  await page.getByRole('button', { name: 'Save marks' }).click();
  await expect(page.getByText('Marks saved')).toBeVisible();
  await page.screenshot({ path: info.outputPath('marks-entry.png') });

  await page.goBack();
  await page.getByRole('button', { name: 'Publish' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Publish' }).click();
  await expect(page.getByRole('button', { name: 'Unpublish' })).toBeVisible();

  const context = await browser.newContext({ ...info.project.use });
  const parent = await context.newPage();
  await loginParent(parent);
  await parent.goto('/results');
  await parent.getByRole('button', { name: /Aarav/ }).click();
  await expect(parent.getByRole('heading', { name })).toBeVisible();
  await expect(parent.getByRole('cell', { name: '19.5 / 20' }).first()).toBeVisible();
  await parent.screenshot({ path: info.outputPath('parent-results.png') });
  await context.close();
  expect(errors).toEqual([]);
});
