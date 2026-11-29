import { expect, type Page } from '@playwright/test';

export const PASSWORD = 'Demo@123';

export async function loginWithPassword(page: Page, identifier: string, password = PASSWORD) {
  await page.goto('/');
  await page.getByLabel('Email or mobile number').fill(identifier);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('.auth')).toHaveCount(0); // signed in, app shell rendered
}

/** Parent password login (OTP requests are rate-limited per phone, so only one test uses OTP). */
export async function loginParent(page: Page, school: 'Kashi' | 'Gomti' = 'Kashi') {
  await page.goto('/');
  await page.getByLabel('Email or mobile number').fill('9876500001');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: new RegExp(school) }).click();
  await expect(page.locator('.auth')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /Namaste/ })).toBeVisible();
}

export async function loginParentOtp(page: Page, school: 'Kashi' | 'Gomti' = 'Kashi') {
  await page.goto('/');
  await page.getByRole('button', { name: 'Mobile OTP' }).click();
  await page.getByLabel('Mobile number').fill('9876500001');
  await page.getByRole('button', { name: 'Send OTP' }).click();
  const code = (await page.locator('.alert b.mono').textContent())!.trim();
  for (let i = 0; i < code.length; i++) await page.getByLabel(`OTP digit ${i + 1}`).fill(code[i]);
  await page.getByRole('button', { name: new RegExp(school) }).click();
  await expect(page.locator('.auth')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /Namaste/ })).toBeVisible();
}

export const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1200) <= 768;

/** Collects page errors so tests can assert a screen rendered cleanly. */
export function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}
