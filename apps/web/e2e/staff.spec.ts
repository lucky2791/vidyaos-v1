import { expect, test } from '@playwright/test';
import { isMobile, loginWithPassword, trackErrors } from './helpers';

test.describe('school staff', () => {
  test('admin signs in and sees the dashboard KPIs', async ({ page }) => {
    const errors = trackErrors(page);
    await loginWithPassword(page, 'admin@kvp.school');
    await expect(page.getByRole('heading', { name: /Good (morning|afternoon|evening), Rajiv/ })).toBeVisible();
    if (isMobile(page)) {
      await expect(page.getByText("Today's attendance")).toBeVisible();
      await expect(page.getByRole('link', { name: 'Students' })).toBeVisible(); // bottom tab
    } else {
      await expect(page.getByText('Active students')).toBeVisible();
      await expect(page.getByText('Collected this month')).toBeVisible();
      await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
    }
    expect(errors).toEqual([]);
  });

  test('admin admits a student and opens the profile', async ({ page }) => {
    await loginWithPassword(page, 'admin@kvp.school');
    await page.goto('/students?new=1');
    const adm = `E2E/${test.info().project.name}/${Date.now() % 100000}`;
    await page.getByLabel('First name').fill('Kavya');
    await page.getByLabel('Last name').fill('Tripathi');
    await page.getByLabel('Admission no.').fill(adm);
    await page.getByLabel('Class & section').selectOption({ label: 'Class 4-A' });
    await page.locator('#g0-name').fill('Alok Tripathi');
    await page.locator('#g0-phone').fill(`94150${String(Date.now()).slice(-5)}`);
    await page.getByRole('button', { name: 'Admit student' }).last().click();
    await expect(page.getByText('Kavya admitted')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Kavya Tripathi' }).last()).toBeVisible();
    await expect(page.getByText('Alok Tripathi')).toBeVisible();
  });

  test('student search and filters', async ({ page }) => {
    await loginWithPassword(page, 'admin@kvp.school');
    await page.goto('/students');
    await page.getByLabel('Search students').last().fill('Maurya');
    await expect(page.getByText('Aarav Maurya').first()).toBeVisible();
  });

  test('accountant collects a counter payment on an overdue invoice', async ({ page }) => {
    await loginWithPassword(page, 'accounts@kvp.school');
    await page.goto('/fees?status=overdue');
    if (isMobile(page)) await page.locator('.m-item').first().click();
    else await page.locator('tbody tr').first().click();
    await expect(page.getByRole('cell', { name: 'Balance', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Collect payment' }).click();
    const popup = page.waitForEvent('popup').catch(() => null);
    await page.getByRole('button', { name: 'Record & print receipt' }).click();
    await expect(page.getByText('Payment recorded')).toBeVisible();
    await popup;
    await expect(page.locator('.badge', { hasText: 'paid' }).first()).toBeVisible();
  });

  test('principal publishes a circular to selected classes', async ({ page }) => {
    await loginWithPassword(page, 'principal@kvp.school');
    await page.goto('/circulars?new=1');
    const title = `Science fair ${test.info().project.name} ${Date.now() % 10000}`;
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Message').fill('The science fair is on Saturday. Parents are welcome.');
    await page.getByLabel('Send to').selectOption('classes');
    await page.getByRole('button', { name: 'Class 5', exact: true }).click();
    await page.getByRole('button', { name: 'Publish & notify' }).click();
    await expect(page.getByText('Circular published')).toBeVisible();
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    await expect(page.getByText(/of \d+ read/)).toBeVisible();
  });

  test('admin changes a setting from the generated settings screen', async ({ page }) => {
    await loginWithPassword(page, 'admin@kvp.school');
    await page.goto('/settings');
    await page.getByRole('spinbutton', { name: 'Grace period (days)' }).fill('7');
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByText('1 setting saved')).toBeVisible();
    await page.getByRole('button', { name: 'Reset Grace period (days)' }).click();
    await expect(page.getByText('reset to default')).toBeVisible();
  });

  test('reports render and export', async ({ page }) => {
    await loginWithPassword(page, 'admin@kvp.school');
    await page.goto('/reports?tab=defaulters');
    await expect(page.getByText('Students with overdue fees')).toBeVisible();
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export CSV' }).click();
    expect((await dl).suggestedFilename()).toMatch(/defaulters-.*\.csv/);
  });
});

test('phone menu opens every screen from the middle button', async ({ page }, info) => {
  test.skip(!isMobile(page), 'phones only');
  const errors = trackErrors(page);
  await loginWithPassword(page, 'admin@kvp.school');
  const bar = page.getByRole('navigation', { name: 'Main' });
  await expect(bar.getByRole('link')).toHaveCount(4);
  await bar.getByRole('button', { name: 'Open menu' }).click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu.getByRole('link', { name: 'School buses' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('menu.png') });
  await menu.getByLabel('Search menu').fill('audit');
  await expect(menu.getByRole('link', { name: 'School buses' })).toHaveCount(0);
  await menu.getByRole('link', { name: 'Audit log' }).click();
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
  // Escape and the same button both close it.
  await bar.getByRole('button', { name: 'Open menu' }).click();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await bar.getByRole('button', { name: 'Open menu' }).click();
  await bar.getByRole('button', { name: 'Close menu' }).click();
  await expect(menu).toHaveCount(0);
  await page.goto('/');
  await page.screenshot({ path: info.outputPath('bar.png') });
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: info.outputPath('bar-small.png') });
  expect(errors).toEqual([]);
});
