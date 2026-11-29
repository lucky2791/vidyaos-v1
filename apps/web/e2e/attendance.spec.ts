import { expect, test } from '@playwright/test';
import { loginWithPassword } from './helpers';

test.describe('teacher attendance', () => {
  test('marks attendance online, then offline with automatic sync', async ({ page, context }) => {
    await loginWithPassword(page, 'teacher@kvp.school');
    await page.goto('/attendance');
    const holiday = await page.getByText('attendance is not taken today').isVisible().catch(() => false);
    test.skip(holiday, 'Today is a school holiday in the demo calendar');
    await page.getByText('Nursery-A').first().click();
    await expect(page.locator('.roster-row').first()).toBeVisible();

    // Online: mark first student absent and save.
    await page.locator('.roster-row').first().getByRole('button', { name: 'Absent' }).click();
    await page.getByRole('button', { name: /^Save/ }).click();
    await expect(page.getByText(/Attendance saved/)).toBeVisible();

    // Offline: change a mark, save → queued on the device.
    await page.getByText('Nursery-A').first().click();
    await expect(page.locator('.roster-row').first()).toBeVisible();
    await context.setOffline(true);
    await page.locator('.roster-row').nth(1).getByRole('button', { name: 'Late' }).click();
    await page.getByRole('button', { name: /^Save/ }).click();
    await expect(page.getByText('Saved on this device')).toBeVisible();
    await expect(page.getByText(/waiting to sync/)).toBeVisible();

    // Back online → the outbox flushes and the server has the mark.
    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.getByText(/offline change.* synced/)).toBeVisible({ timeout: 15_000 });
    await page.goto('/attendance');
    await page.getByText('Nursery-A').first().click();
    await expect(page.locator('.roster-row').nth(1).getByRole('button', { name: 'Late' })).toHaveAttribute('aria-pressed', 'true');
  });
});
