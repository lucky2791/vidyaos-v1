import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { PASSWORD, loginWithPassword } from './helpers';

// The code an authenticator app would show.
function totp(secret: string, offset = 0) {
  const bits = [...secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset));
  const mac = createHmac('sha1', key).update(counter).digest();
  const at = mac[mac.length - 1]! & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

test('two-step sign-in: switch on, sign in with the code, switch off', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'changes one shared account');
  await loginWithPassword(page, 'principal@kvp.school');
  await page.goto('/account');
  await page.getByLabel('Your password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Set up' }).click();
  const secret = (await page.getByTestId('two-step-secret').innerText()).trim();
  // Each code works once, so each step below uses a later 30-second slot.
  await page.getByLabel('6-digit code from the app').fill(totp(secret, -1));
  await page.getByRole('button', { name: 'Switch on' }).click();
  await expect(page.getByRole('button', { name: 'Switch off' })).toBeVisible();

  await page.getByRole('button', { name: 'Sign out' }).first().click();
  await page.getByLabel('Email or mobile number').fill('principal@kvp.school');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await page.getByLabel('Authenticator code').fill(totp(secret, 0));
  await page.getByRole('button', { name: 'Verify' }).click();
  await expect(page).not.toHaveURL(/\/login/);

  await page.goto('/account');
  await page.getByLabel('6-digit code from the app').fill(totp(secret, 1));
  await page.getByRole('button', { name: 'Switch off' }).click();
  await expect(page.getByRole('button', { name: 'Set up' })).toBeVisible();
});

test('signing out while offline stays signed out when the connection returns', async ({ page, context }) => {
  await loginWithPassword(page, 'accounts@kvp.school');
  await page.goto('/account');
  // The side menu has its own button, hidden on a phone. Wait for the screen before cutting the network.
  const signOut = page.getByRole('button', { name: 'Sign out' }).filter({ visible: true }).first();
  await expect(signOut).toBeVisible();
  await context.setOffline(true);
  await signOut.click();
  await expect(page.locator('.auth')).toBeVisible();
  await context.setOffline(false);
  await page.goto('/home');
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
  // Also after another reload: the server's session was ended, not only hidden.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});

test('forgot password opens the OTP reset form', async ({ page }) => {
  await page.goto('/login');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await expect(page.getByLabel('Email or mobile number')).toBeVisible();
  await page.getByRole('button', { name: 'Back to sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
});
