import { expect, test, type Page } from '@playwright/test';
import { loginWithPassword, PASSWORD, trackErrors } from './helpers';

const noSideScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

test('a school registers, pays with the test gateway and signs in', async ({ page, browser }, info) => {
  // The platform admin prices a plan first.
  const office = await browser.newContext();
  const admin = await office.newPage();
  await loginWithPassword(admin, 'admin@ethersoftex.org');
  await admin.goto('/plans');
  await admin.getByRole('button', { name: 'Edit Standard' }).click();
  await admin.getByLabel('Price per student per year (₹)').fill('300');
  await admin.getByRole('button', { name: 'Save plan' }).click();
  await expect(admin.getByText('/ student / year')).toBeVisible();

  const errors = trackErrors(page);
  const email = `head-${info.project.name}@newschool.example`;
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);
  await page.screenshot({ path: info.outputPath('login.png') });
  await page.getByRole('link', { name: 'Create your school account' }).click();
  await expect(page.getByRole('heading', { name: 'Create your school' })).toBeVisible();
  await page.getByLabel('Number of students').fill('100');
  // 100 students × ₹300 = ₹30,000 + 18% GST
  await expect(page.getByText('₹35,400')).toBeVisible();
  await noSideScroll(page);
  await page.screenshot({ path: info.outputPath('plan.png'), fullPage: true });
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByLabel('School name').fill(`New Era School ${info.project.name}`);
  await page.getByLabel('City').fill('Prayagraj');
  await page.getByRole('radio', { name: /Online, into our Razorpay account/ }).check();
  await noSideScroll(page);
  await page.getByRole('button', { name: 'Continue' }).click();

  await page.getByLabel('Your name').fill('Neha Singh');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Mobile number').fill(info.project.name === 'desktop' ? '9812345670' : '9812345671');
  await page.getByLabel('Password', { exact: true }).fill(`${PASSWORD}-new`);
  await page.getByLabel('Repeat password').fill(`${PASSWORD}-new`);
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByText('₹35,400')).toBeVisible();
  await page.getByRole('checkbox').check();
  await noSideScroll(page);
  // The form uses the whole width of a phone.
  const form = (await page.locator('.auth-form').boundingBox())!;
  if (page.viewportSize()!.width <= 900) expect(form.width).toBeGreaterThanOrEqual(page.viewportSize()!.width - 1);
  await page.screenshot({ path: info.outputPath('review.png'), fullPage: true });
  await page.getByRole('button', { name: 'Pay and create school' }).click();
  await page.getByRole('button', { name: 'Complete test payment' }).click();
  await expect(page.getByRole('heading', { name: /is set up/ })).toBeVisible();
  await page.screenshot({ path: info.outputPath('done.png'), fullPage: true });

  await page.getByRole('link', { name: 'Sign in to your school' }).click();
  await page.getByLabel('Email or mobile number').fill(email);
  await page.getByLabel('Password').fill(`${PASSWORD}-new`);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.auth')).toHaveCount(0);
  await expect(page.getByText('Connect your Razorpay account')).toBeVisible();

  await admin.goto('/plans');
  await admin.getByRole('tab', { name: 'Website signups' }).click();
  await expect(admin.getByText(`New Era School ${info.project.name}`).first()).toBeVisible();
  await office.close();
  expect(errors).toEqual([]);
});
