import { expect, test } from '@playwright/test';
import { openApp, product, tab } from './helpers';

test('add a new product with a barcode, find it on Sell, and sell it', async ({ page }) => {
  const errors = await openApp(page);
  await tab(page, 'Stock');
  await page.locator('.add-product-bar').click();
  await page.getByLabel('Name').fill('Test Biscuits');
  await page.getByLabel('Selling price').fill('1200');
  await page.getByLabel('Buying price').fill('900');
  await page.getByRole('textbox', { name: /^Barcode/ }).fill('6009876543210');
  await page.getByLabel('Starting stock').fill('12');
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.locator('.stock-row', { hasText: 'Test Biscuits' })).toContainText('12');

  // On Sell, typing the barcode finds it.
  await tab(page, 'Sell');
  await page.getByPlaceholder('Name or barcode').fill('6009876543210');
  await expect(page.locator('.product-card').first()).toContainText('Test Biscuits');
  await product(page, 'Test Biscuits').click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await expect(page.getByText(/saved/)).toBeVisible();
  await page.getByPlaceholder('Name or barcode').fill('');
  await expect(product(page, 'Test Biscuits')).toContainText('11 in stock');
  expect(errors).toEqual([]);
});

test('a delivery adds to stock', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Stock');
  await page.locator('.stock-row', { hasText: 'Soap bar' }).click();
  await expect(page.locator('.sheet')).toContainText('18');
  await page.getByRole('button', { name: 'One more' }).first().click();
  await page.getByRole('button', { name: 'One more' }).first().click();
  const add = page.getByRole('button', { name: /^Add \d+ to stock/ });
  const n = Number((await add.innerText()).match(/\d+/)![0]);
  expect(n).toBeGreaterThanOrEqual(2);
  await add.click();
  await expect(page.locator('.stock-row', { hasText: 'Soap bar' })).toContainText(`${18 + n}in stock`);
});
