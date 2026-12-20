import { expect, test } from '@playwright/test';
import { openApp, tab } from './helpers';

test('a cashier with a PIN can sell but cannot see profit or settings', async ({ page }) => {
  await openApp(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: /Staff/ }).click();
  await page.getByPlaceholder('Name', { exact: true }).fill('Test Amina');
  await page.getByPlaceholder('PIN', { exact: true }).fill('4321');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Test Amina').first()).toBeVisible();

  // The owner sees profit.
  await tab(page, 'Report');
  await expect(page.locator('.kpi.profit')).toBeVisible();

  // Switch to the cashier: a wrong PIN is refused, the right one works.
  await tab(page, 'More');
  await page.getByRole('button', { name: /Switch user/ }).click();
  await page.locator('.client-row', { hasText: 'Test Amina' }).click();
  await page.locator('.pin-input').fill('1111');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText('Wrong PIN. Try again.')).toBeVisible();
  await page.locator('.pin-input').fill('4321');
  await page.getByRole('button', { name: 'Unlock' }).click();

  await tab(page, 'Sell');
  await expect(page.getByText('Selling as Test Amina')).toBeVisible();
  await tab(page, 'Report');
  await expect(page.locator('.kpi.profit')).toHaveCount(0);
  await tab(page, 'More');
  await expect(page.getByRole('button', { name: /Staff/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Money and payments/ })).toHaveCount(0);
});
