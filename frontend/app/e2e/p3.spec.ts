import { expect, test } from '@playwright/test';
import { isMobile, loginParent, loginWithPassword, trackErrors } from './helpers';

// Desktop shell only; the desktop and mobile projects share one database, so each run uses its own names.
const uid = () => Date.now().toString().slice(-8);
const isbn = () => `978${Date.now().toString().slice(-10)}`;

test.describe('library, canteen and sports desks', () => {
  test.beforeEach(({ page }) => { test.skip(isMobile(page), 'desktop desks'); });

  test('library: adds a book by ISBN, refuses a duplicate scan, audits the shelf', async ({ page }) => {
    const errors = trackErrors(page);
    await loginWithPassword(page, 'admin@kvp.school');
    await page.goto('/library');
    await page.getByRole('button', { name: 'Catalogue' }).click();

    const code = isbn();
    const title = `E2E Book ${uid()}`;
    await page.getByRole('button', { name: 'Add book' }).click();
    await page.getByLabel('ISBN (scan or type)').fill(code);
    await page.getByLabel('Title').fill(title);
    await page.getByLabel('Copies').fill('2');
    await page.getByRole('button', { name: 'Add book' }).last().click();
    await expect(page.getByText(/Copy numbers: LIB-\d+, LIB-\d+/)).toBeVisible();

    // The same ISBN is found, so the form offers copies, not a second book.
    await page.getByRole('button', { name: 'Add book' }).click();
    await page.getByLabel('ISBN (scan or type)').fill(code);
    await page.getByLabel('Title').click(); // leaves the ISBN field, which looks it up
    await expect(page.getByText('Already in the catalogue')).toBeVisible();
    await page.getByRole('button', { name: 'Add copies' }).click();
    await expect(page.getByText(/Copies added: LIB-\d+/)).toBeVisible();

    // Stock audit: start (or carry on), scan, finish.
    await page.getByRole('button', { name: 'Stock audit' }).click();
    const start = page.getByRole('button', { name: 'Start audit' });
    if (await start.isVisible().catch(() => false)) await start.click();
    await expect(page.getByText('Scan a copy')).toBeVisible();
    await expect(page.getByText('On shelf (expected)')).toBeVisible();
    await page.getByRole('button', { name: 'Finish, keep as is' }).click();
    await expect(page.getByRole('button', { name: 'Start audit' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('canteen: takes a pre-order and moves it to collected', async ({ page }) => {
    const errors = trackErrors(page);
    await loginWithPassword(page, 'admin@kvp.school');
    await page.goto('/canteen');
    const item = `E2E snack ${uid()}`;
    await page.getByRole('button', { name: 'Add item' }).click();
    await page.getByLabel('Name').fill(item);
    await page.getByLabel('Price ₹').fill('25');
    await page.getByLabel('Stock').fill('30');
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByText(item)).toBeVisible();

    await page.getByRole('button', { name: 'Pre-orders' }).click();
    await page.getByRole('button', { name: 'New pre-order' }).click();
    await page.getByLabel('Find a student').fill('an');
    await page.locator('.modal .m-item').first().click();
    const value = await page.locator('#p-item option', { hasText: item }).getAttribute('value');
    await page.getByLabel('Item').selectOption(value!);
    await page.getByLabel('Quantity').fill('2');
    await page.getByRole('button', { name: 'Place order' }).click();
    await expect(page.getByText(`2 × ${item}`).first()).toBeVisible();

    const row = page.locator('.m-item', { hasText: `2 × ${item}` }).first();
    await row.getByRole('button', { name: 'Ready' }).click();
    await expect(page.getByText(/Marked ready/)).toBeVisible();
    await row.getByRole('button', { name: 'Collected' }).click();
    await expect(page.getByText('Handed over')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('sports: records an achievement', async ({ page }) => {
    const errors = trackErrors(page);
    await loginWithPassword(page, 'admin@kvp.school');
    await page.goto('/sports');
    await page.getByRole('button', { name: 'Achievements' }).click();
    await page.getByLabel('Find a student').fill('an');
    await page.getByRole('button', { name: /Nursery-A/ }).first().click();
    await expect(page.getByRole('button', { name: 'Change', exact: true })).toBeVisible();
    const title = `E2E cup ${uid()}`;
    await page.getByLabel('What was won').fill(title);
    await page.getByLabel('Position').fill('1st');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText(/Recorded for/)).toBeVisible();
    await expect(page.getByText(title)).toBeVisible();
    expect(errors).toEqual([]);
  });
});

test.describe('school switches features on and off', () => {
  test('turning Library off hides it from the menu, and back on shows it again', async ({ page }) => {
    test.skip(isMobile(page), 'desktop settings');
    await loginWithPassword(page, 'admin@kvp.school');
    await page.goto('/settings?tab=features');
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    const sw = () => page.getByRole('switch', { name: 'Library on' });
    // The page reloads the profile after each change, so click and then wait for the new state.
    if (!(await sw().isChecked())) { await sw().click(); await expect(page.getByText('Library is now on')).toBeVisible(); }
    await expect(sw()).toBeChecked();
    try {
      await sw().click();
      await expect(page.getByText('Library is now off')).toBeVisible();
      await expect(sw()).not.toBeChecked();
      await expect(nav.getByRole('link', { name: 'Library' })).toHaveCount(0);
    } finally {
      if (!(await sw().isChecked())) await sw().click();
    }
    await expect(sw()).toBeChecked();
    await expect(nav.getByRole('link', { name: 'Library' })).toBeVisible();
  });
});

test.describe('desks open without errors', () => {
  const desks: [string, string][] = [
    ['/leader', 'Leadership'], ['/academic', 'Academic desk'], ['/family', 'Parent services'], ['/store', 'Store & maintenance'],
    ['/patrol', 'Security patrol'], ['/hostel', 'Hostel'], ['/camp', 'Health camp'], ['/incidents', 'Exam incidents'],
  ];
  for (const [path, heading] of desks) {
    test(`staff ${path}`, async ({ page }) => {
      test.skip(isMobile(page), 'desktop desks');
      const errors = trackErrors(page);
      await loginWithPassword(page, 'admin@kvp.school');
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expect(page.getByText(/Something went wrong/i)).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }

  const parentPages: [string, string][] = [
    ['/questions', 'Ask a teacher'], ['/counselling', 'Counsellor'], ['/activities', 'House & clubs'], ['/career', 'Career interest quiz'],
    ['/surveys', 'School surveys'], ['/scholarship', 'Scholarship'], ['/store', 'School store'], ['/practice', 'Practice cards'], ['/ebooks', 'E-books'],
  ];
  for (const [path, heading] of parentPages) {
    test(`parent ${path}`, async ({ page }) => {
      const errors = trackErrors(page);
      await loginParent(page);
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
      await page.waitForLoadState('networkidle');
      await expect(page.getByText(/Something went wrong/i)).toHaveCount(0);
      expect(errors).toEqual([]);
    });
  }
});
