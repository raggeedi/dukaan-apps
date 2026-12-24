import { expect, test } from '@playwright/test';
import { openApp, product, tab } from './helpers';

test('Back closes the checkout and the cart, and keeps what is in it', async ({ page }) => {
  const errors = await openApp(page);
  await product(page, 'Soap bar').click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: /Checkout|payment|Pay/ }).last().click();
  await expect(page.getByRole('button', { name: 'Exact' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Exact' })).toHaveCount(0);
  await expect(page.locator('.sheet')).toHaveCount(1); // the cart
  await page.goBack();
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(page.locator('.cart-bar')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Back closes only the list on top of the product form, then the form, then goes to Sell', async ({ page }) => {
  const errors = await openApp(page);
  await tab(page, 'Stock');
  await page.getByRole('button', { name: /Add product|New product/ }).first().click();
  await page.getByLabel(/^Name/).fill('Shaah');
  await page.locator('.pic-row').click();
  await expect(page.locator('.sheet-backdrop')).toHaveCount(2);
  await page.goBack();
  await expect(page.locator('.sheet-backdrop')).toHaveCount(1);
  await expect(page.getByLabel(/^Name/)).toHaveValue('Shaah');
  await page.goBack();
  await expect(page.locator('.sheet-backdrop')).toHaveCount(0);
  await expect(page.locator('.stock-row').first()).toBeVisible();
  await page.goBack();
  await expect(product(page, 'Soap bar')).toBeVisible();
  // Forward does nothing, and the app still works after it.
  await page.goForward().catch(() => {});
  await product(page, 'Soap bar').click();
  await expect(page.locator('.cart-bar')).toBeVisible();
  expect(errors).toEqual([]);
});
