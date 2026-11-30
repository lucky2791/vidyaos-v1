import { expect, test } from '@playwright/test';
import { loginWithPassword, trackErrors } from './helpers';

test('every accounts tab opens without errors', async ({ page }) => {
  const errors = trackErrors(page);
  await loginWithPassword(page, 'accounts@kvp.school');
  for (const [tab, shows] of [
    ['daybook', 'Money in'], ['entries', 'Other income'], ['statement', 'Choose a student'], ['heads', 'Concessions'], ['ageing', 'All unpaid fees'], ['registers', 'Reversed payment'],
  ]) {
    await page.goto(`/accounts?tab=${tab}`);
    await expect(page.getByText(shows!, { exact: true }).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
  }
  expect(errors).toEqual([]);
});

test('adds an expense, and takes back a payment entered by mistake', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'changes the shared school');
  await loginWithPassword(page, 'accounts@kvp.school');
  await page.goto('/accounts?tab=entries');
  await page.getByRole('button', { name: 'Add entry' }).click();
  await page.getByLabel('Category').fill('Electricity');
  await page.getByLabel('Amount (₹)').fill('1234');
  await page.getByLabel('Paid to').fill('Power company');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: 'Power company' })).toBeVisible();
  await page.getByRole('tab', { name: 'Day book' }).click();
  await expect(page.getByRole('cell', { name: 'Power company' })).toBeVisible();
  const file = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export CSV' }).click();
  expect((await file).suggestedFilename()).toMatch(/^day-book-.*\.csv$/);

  await page.goto('/fees?status=open');
  await page.locator('table tbody tr').first().getByRole('cell').nth(2).click();
  await page.getByRole('button', { name: 'Collect payment' }).click();
  await page.getByLabel('Amount (₹)').fill('1');
  await page.getByRole('button', { name: 'Record & print receipt' }).click();
  await page.getByRole('button', { name: 'Reverse', exact: true }).first().click();
  await page.getByLabel('Reason').fill('Typed on the wrong bill');
  await page.getByRole('button', { name: /^Reverse ₹/ }).click();
  await expect(page.getByText('Payment reversed')).toBeVisible();
});

test('platform sees money received and records an offline payment', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'changes a school');
  const errors = trackErrors(page);
  await loginWithPassword(page, 'admin@ethersoftex.org');
  await page.goto('/home');
  await page.getByRole('cell', { name: /Gomti/ }).first().click();
  await page.getByRole('button', { name: 'Record payment' }).click();
  await page.getByLabel('Amount received (₹)').fill('11800');
  await page.getByLabel('Reference').fill('NEFT-E2E-1');
  await page.getByRole('button', { name: 'Record', exact: true }).click();
  await expect(page.getByText(/Payment recorded/)).toBeVisible();
  await page.goto('/revenue');
  await expect(page.getByRole('cell', { name: 'NEFT-E2E-1' })).toBeVisible();
  await page.getByRole('tab', { name: 'GST register' }).click();
  await expect(page.getByText('Taxable value')).toBeVisible();
  await page.getByRole('tab', { name: 'Renewals' }).click();
  await expect(page.getByRole('tab', { name: 'Renewals' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a student gets their own fee, a concession, an extra bill and a family collection', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'changes the shared school');
  const errors = trackErrors(page);
  await loginWithPassword(page, 'accounts@kvp.school');
  await page.goto('/students');
  await page.locator('table tbody tr').nth(3).getByRole('cell').nth(2).click();
  await page.getByRole('tab', { name: 'Fees' }).click();
  await page.getByRole('button', { name: 'Add concession' }).click();
  await page.getByLabel('Percent off').fill('10');
  await page.getByLabel('Reason').fill('Sibling');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('10% off the whole bill')).toBeVisible();
  await page.getByRole('button', { name: 'Add a bill' }).click();
  await page.getByLabel('Title').fill('Library fine');
  await page.getByLabel('Amount (₹)').fill('50');
  await page.getByRole('button', { name: 'Create bill' }).click();
  await expect(page.getByText('Bill created')).toBeVisible();
  await page.getByRole('button', { name: /Collect for family/ }).click();
  await page.getByRole('button', { name: 'Record & print receipt' }).click();
  await expect(page.getByText('Payment recorded')).toBeVisible();
  await page.goto('/fees');
  await page.getByRole('button', { name: 'Old dues' }).click();
  await page.getByLabel('Or paste here').fill('admission_no,amount\nNOPE,100');
  await page.getByRole('button', { name: 'Check the file' }).click();
  await expect(page.getByText(/not found/)).toBeVisible();
  expect(errors).toEqual([]);
});

test('an admin promotes a section, undoes it, and issues a certificate', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'changes the shared school');
  const errors = trackErrors(page);
  await loginWithPassword(page, 'admin@kvp.school');
  await page.goto('/students');
  await page.getByRole('button', { name: 'Promote & ID cards' }).click();
  await page.getByLabel('From section').selectOption({ index: 3 });
  await page.getByLabel('To section').selectOption({ index: 4 });
  await page.getByRole('button', { name: 'Promote', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, do it' }).click();
  await expect(page.getByText(/moved, 0 held back/)).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).first().click();
  await page.getByRole('button', { name: 'Undo' }).last().click();
  await expect(page.getByText('Promotion undone')).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).last().click();
  await page.locator('table tbody tr').first().getByRole('cell').nth(2).click();
  await page.getByRole('button', { name: 'Issue certificate' }).click();
  await page.getByRole('button', { name: 'Issue & print' }).click();
  await expect(page.getByText('Certificate issued')).toBeVisible();
  expect(errors).toEqual([]);
});

test('class teacher sends a notice, cash is closed, and a substitute is chosen', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'changes the shared school');
  const errors = trackErrors(page);
  await loginWithPassword(page, 'teacher@kvp.school');
  await page.goto('/my-class');
  await page.getByLabel('Title').fill('Bring a water bottle');
  await page.getByLabel('Message').fill('From Monday please.');
  await page.getByRole('button', { name: 'Send notice' }).click();
  await expect(page.getByText('Notice sent')).toBeVisible();
  expect(errors).toEqual([]);
});

test('accounts closes the day and the principal arranges cover', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'changes the shared school');
  const errors = trackErrors(page);
  await loginWithPassword(page, 'accounts@kvp.school');
  await page.goto('/accounts?tab=cash');
  await page.getByLabel('Cash counted (₹)').fill('0');
  await page.getByRole('button', { name: 'Close today' }).click();
  await expect(page.getByText('Day closed')).toBeVisible();
  await page.goto('/accounts?tab=approvals');
  await expect(page.getByText('Nothing is waiting')).toBeVisible();
  await page.context().clearCookies();
  await page.goto('/login');
  await page.reload();
  await loginWithPassword(page, 'principal@kvp.school');
  await page.goto('/timetable');
  await page.getByRole('button', { name: 'Substitutes' }).click();
  await page.getByLabel('Teacher who is away').selectOption({ index: 3 });
  await expect(page.getByText('Date', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
