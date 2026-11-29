import { expect, test, type Page } from '@playwright/test';
import { loginParent, loginWithPassword, trackErrors } from './helpers';

// Tests must not depend on the map tile servers.
const noTiles = (page: Page) => page.route('**/tile.openstreetmap.org/**', (r) => r.abort());
const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

test('driver runs a trip and the parent follows the bus', async ({ page, browser }, info) => {
  test.setTimeout(90_000); // two people, two devices
  const errors = trackErrors(page);
  const context = await browser.newContext({ ...info.project.use, permissions: ['geolocation'], geolocation: { latitude: 25.3109, longitude: 82.9877 } });
  const driver = await context.newPage();
  const driverErrors = trackErrors(driver);
  await loginWithPassword(driver, 'driver@kvp.school');
  await driver.getByRole('button', { name: 'Start pickup' }).click();
  await expect(driver.getByText(/Location sent at/)).toBeVisible();
  const row = driver.getByRole('group', { name: 'Aarav Maurya' });
  await row.getByRole('button', { name: 'Got on' }).click();
  await expect(row.getByRole('button', { name: 'Got off' })).toBeVisible();
  await noSideScroll(driver);
  await driver.screenshot({ path: info.outputPath('driver.png'), fullPage: true });

  await noTiles(page);
  await loginParent(page);
  await page.goto('/bus');
  await expect(page.getByText('Coming to school')).toBeVisible();
  await expect(page.getByText(/On the bus/)).toBeVisible();
  await expect(page.getByLabel('Map showing the school bus')).toBeVisible();
  await expect(page.getByRole('img', { name: 'School bus' })).toBeVisible();
  await noSideScroll(page);
  await page.screenshot({ path: info.outputPath('parent-bus.png'), fullPage: true });

  await row.getByRole('button', { name: 'Got off' }).click();
  await driver.getByRole('button', { name: 'End trip' }).click();
  await driver.getByRole('dialog').getByRole('button', { name: 'End trip' }).click();
  await expect(driver.getByRole('button', { name: 'Start pickup' })).toBeVisible();
  await expect(page.getByText('The bus is not on a trip')).toBeVisible({ timeout: 20_000 });
  await context.close();
  expect([...errors, ...driverErrors]).toEqual([]);
});

test('office manages a bus route; Ask Vidya waits for an AI key', async ({ page }, info) => {
  const errors = trackErrors(page);
  const name = `Route ${info.project.name}`;
  await loginWithPassword(page, 'admin@kvp.school');
  await page.goto('/transport');
  await page.getByRole('button', { name: 'Add route' }).click();
  await page.getByLabel('Route name').fill(name);
  await page.getByLabel('Vehicle number').fill('UP65 ZZ 1000');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  const card = page.locator('section.card', { hasText: name });
  await card.getByRole('button', { name: 'Stops and students' }).click();
  await card.getByLabel('New stop name').fill('Lanka gate');
  await card.getByRole('button', { name: 'Add stop' }).click();
  await expect(card.getByRole('button', { name: 'Remove stop Lanka gate' })).toBeVisible();
  await card.getByLabel('Find a student to add').fill('an');
  await card.getByRole('button', { name: 'Add', exact: true }).first().click();
  await expect(card.getByText('Students (1)')).toBeVisible();
  await card.getByLabel(/^Stop of /).selectOption({ label: 'Lanka gate' });
  await noSideScroll(page);
  await page.screenshot({ path: info.outputPath('transport.png'), fullPage: true });
  await card.getByRole('button', { name: 'Edit route' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog').last().getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText(name)).toHaveCount(0);

  await page.goto('/ask');
  await expect(page.getByText('AI is not set up')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Ask Vidya shows the answer and what is sent', async ({ page }, info) => {
  const errors = trackErrors(page);
  // The AI itself is covered by the API tests; here only the screen is checked.
  await page.route('**/api/ai/status', (r) => r.fulfill({ json: { enabled: true, remaining: 5 } }));
  await page.route('**/api/ai/ask', (r) => r.fulfill({ json: { answer: 'Class 6 has the most pending fees.', remaining: 4 } }));
  await loginWithPassword(page, 'principal@kvp.school');
  await page.goto('/ask');
  await expect(page.getByText(/Only class-wise totals and your question are sent/)).toBeVisible();
  await page.getByLabel('Your question').fill('Kis class ki fee sabse zyada baaki hai?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText('Class 6 has the most pending fees.')).toBeVisible();
  await noSideScroll(page);
  await page.screenshot({ path: info.outputPath('ask.png'), fullPage: true });
  expect(errors).toEqual([]);
});
