import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { isMobile, loginWithPassword, trackErrors } from './helpers';

const noSideScroll = async (page: import('@playwright/test').Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

test('data table: sort, hide a column, select rows and export to Excel', async ({ page }, info) => {
  test.skip(isMobile(page), 'phones use lists');
  const errors = trackErrors(page);
  await loginWithPassword(page, 'admin@kvp.school');
  await page.goto('/students');
  const table = page.getByRole('table', { name: 'Students' });
  await table.getByRole('button', { name: 'Student' }).click();
  await expect(page).toHaveURL(/sort=name/);
  await page.getByRole('button', { name: 'Columns' }).click();
  await page.getByLabel('Parent').uncheck();
  await expect(table.getByRole('columnheader', { name: 'Parent' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Columns' }).click();
  await page.screenshot({ path: info.outputPath('students.png') });

  await table.getByRole('checkbox', { name: 'Select row' }).first().check();
  await expect(page.getByText('1 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Clear' }).click();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: /Excel/ }).click();
  const file = await (await download).path();
  const bytes = readFileSync(file);
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
  const text = bytes.toString('utf8');
  expect(text).toContain('Admission no.');
  expect(text).not.toContain('>Parent<'); // hidden columns stay out
  expect((text.match(/<row r=/g) ?? []).length).toBeGreaterThan(300); // every page, not just this one
  info.attach('students.xlsx', { path: file });

  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('menuitem', { name: /PDF/ }).click();
  const sheet = await popup;
  await expect(sheet.getByRole('heading', { name: 'Students' })).toBeVisible();
  await expect(sheet.locator('tbody tr').nth(300)).toBeAttached();
  expect(errors).toEqual([]);
});

test('theme choice, command palette and sidebar groups', async ({ page }, info) => {
  test.skip(isMobile(page), 'desktop shell');
  const errors = trackErrors(page);
  await loginWithPassword(page, 'admin@kvp.school');
  await page.screenshot({ path: info.outputPath('dashboard.png'), fullPage: true });
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search screens' }).fill('audit');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();

  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await nav.getByRole('button', { name: 'Administration' }).click();
  await expect(nav.getByRole('link', { name: 'Settings' })).toHaveCount(0);
  await nav.getByRole('button', { name: 'Administration' }).click();
  await expect(nav.getByRole('link', { name: 'Settings' })).toBeVisible();

  await page.goto('/account');
  await page.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.goto('/');
  await expect(page.getByText('Active students')).toBeVisible();
  await page.screenshot({ path: info.outputPath('dashboard-dark.png') });
  await page.goto('/fees');
  await expect(page.getByRole('table', { name: 'Invoices' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('invoices-dark.png') });
  expect(errors).toEqual([]);
});

test('dark theme on a phone', async ({ page }, info) => {
  test.skip(!isMobile(page), 'phones only');
  await page.emulateMedia({ colorScheme: 'dark' });
  await loginWithPassword(page, 'admin@kvp.school');
  await expect(page.getByText("Today's attendance")).toBeVisible();
  await noSideScroll(page);
  await page.screenshot({ path: info.outputPath('home-dark.png') });
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.screenshot({ path: info.outputPath('menu-dark.png') });
});
