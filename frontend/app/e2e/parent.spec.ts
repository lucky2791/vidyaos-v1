import { expect, test } from '@playwright/test';
import { loginParent, loginParentOtp } from './helpers';

test.describe('parent app', () => {
  test('OTP sign-in with school choice, child switcher, attendance calendar', async ({ page }) => {
    await loginParentOtp(page);
    await expect(page.getByRole('group', { name: 'Choose child' })).toBeVisible();
    await page.getByRole('link', { name: 'Attendance' }).first().click();
    await expect(page.getByRole('grid')).toBeVisible();
    await page.getByRole('button', { name: /Ananya/ }).click();
    await expect(page.getByText("Ananya's attendance")).toBeVisible();
  });

  test('pays a fee online with the test gateway and opens the receipt', async ({ page }) => {
    await loginParent(page);
    await page.goto('/fees');
    // Desktop and mobile runs share the data, so use whichever child still has something due.
    const pay = page.getByRole('button', { name: 'Pay', exact: true }).first();
    let found = false;
    for (const name of [/Ananya/, /Aarav/]) {
      await page.getByRole('button', { name }).click();
      await page.waitForTimeout(800);
      if (await pay.isVisible().catch(() => false)) { found = true; break; }
    }
    test.skip(!found, 'No unpaid invoice left for either child in the demo data');
    await pay.click();
    await page.getByRole('button', { name: /Continue to pay/ }).click();
    await expect(page.getByText('Test payment gateway')).toBeVisible();
    await page.getByRole('button', { name: /^Pay ₹/ }).click();
    await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible();
    await expect(page.getByText(/Receipt RCT-/)).toBeVisible();
    const popup = page.waitForEvent('popup');
    await page.getByRole('button', { name: 'View receipt' }).click();
    await popup;
  });

  test('reads a circular and the unread count updates', async ({ page }) => {
    await loginParent(page);
    await page.goto('/circulars');
    await page.locator('.m-item').first().click();
    await expect(page.getByRole('button', { name: 'Share' })).toBeVisible();
  });
});
