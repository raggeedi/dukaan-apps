import { expect, type Page } from '@playwright/test';

// Opens the app on a fresh phone (each test gets its own empty browser, so its
// own database) and waits until the demo shop is on the Sell screen.
export async function openApp(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto('/');
  await expect(page.locator('.product-card').first()).toBeVisible({ timeout: 30_000 });
  return errors;
}

export const product = (page: Page, name: string) => page.locator('.product-card', { hasText: name });

// The box for the cash the buyer handed over, at Checkout.
export const cashGiven = (page: Page) => page.getByLabel('Type what the buyer handed you');

export async function tab(page: Page, name: 'Sell' | 'Credit' | 'Stock' | 'Report' | 'More' | 'Menu' | 'Meat') {
  await page.locator('nav').getByRole('button', { name, exact: name === 'Meat' }).click();
}
