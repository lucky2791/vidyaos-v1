import { expect, test } from '@playwright/test';
import { isMobile, loginWithPassword, trackErrors } from './helpers';

test.describe('master entry, cards and machines', () => {
  test('the admin adds a subject to the master and removes it', async ({ page }) => {
    const errors = trackErrors(page);
    const name = isMobile(page) ? 'Robotics' : 'Astronomy';
    await loginWithPassword(page, 'admin@kvp.school');
    await page.goto('/master');
    await expect(page.getByRole('heading', { name: /done$/ })).toBeVisible();
    await page.getByRole('tab', { name: 'Subjects' }).click();
    await page.getByRole('button', { name: 'Add subjects' }).click();
    await page.getByLabel('Subjects (comma separated)').fill(name);
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText(name, { exact: true })).toBeVisible();
    // Taken away again: other tests type subjects into a school without a master.
    await page.getByRole('button', { name: `Remove ${name}` }).click();
    await page.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(page.getByText(name, { exact: true })).toHaveCount(0);

    await page.goto('/exams');
    await page.getByRole('link', { name: /Annual|Term|Unit|Half/ }).first().click();
    await expect(page.getByRole('button', { name: 'Date sheet' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('card designs and attendance machines open', async ({ page }) => {
    const errors = trackErrors(page);
    await loginWithPassword(page, 'admin@kvp.school');
    await page.goto('/id-cards');
    await page.getByRole('button', { name: isMobile(page) ? 'Side stripe' : 'Upright' }).click();
    await page.getByRole('button', { name: 'Save design' }).click();
    await expect(page.getByText('Design saved')).toBeVisible();
    await page.getByRole('tab', { name: 'Staff ID' }).click();
    await expect(page.getByRole('button', { name: 'Print staff ID cards' })).toBeEnabled();
    await page.getByRole('tab', { name: 'Admit card' }).click();
    await expect(page.getByLabel('Heading')).toHaveValue('ADMIT CARD');
    await page.goto('/biometric');
    await expect(page.getByText('How to connect a machine')).toBeVisible();
    expect(errors).toEqual([]);
  });
});
