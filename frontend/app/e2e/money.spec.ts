import { expect, test } from '@playwright/test';
import { loginWithPassword } from './helpers';

test('school sees its plan and can connect its own payment account', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'changes the shared school');
  await loginWithPassword(page, 'admin@kvp.school');
  await page.goto('/subscription');
  await expect(page.getByRole('heading', { name: 'Plan & billing' }).first()).toBeVisible();
  await expect(page.getByText('Renew or change plan')).toBeVisible();

  await page.goto('/settings?tab=payments');
  await page.getByLabel('Key ID').fill('rzp_test_E2eSchool1');
  await page.getByLabel('Key secret').fill('e2e-secret-value');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Connected', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('button', { name: 'Remove' }).last().click();
  await expect(page.getByText('Not connected')).toBeVisible();

  // Saving keys switched the school to Razorpay; the demo school goes back to the test gateway.
  await page.goto('/settings?tab=preferences');
  await page.getByRole('combobox', { name: 'Payment gateway' }).selectOption('mock');
  await page.getByRole('button', { name: /^Save/ }).first().click();
  await expect(page.getByText(/setting(s)? saved/)).toBeVisible();
});
