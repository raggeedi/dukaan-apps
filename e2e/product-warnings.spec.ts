import { expect, test } from '@playwright/test';
import { openApp, product, tab } from './helpers';

test('a product that is there already, and a carton’s price typed for one, are asked about', async ({ page }) => {
  const errors = await openApp(page);
  await tab(page, 'Stock');
  await page.locator('.add-product-bar').click();
  const warning = page.locator('.form .form-warning');
  await page.getByLabel('Name *').fill(' bread ');
  await page.getByLabel(/^Selling price/).fill('1500');
  await page.getByLabel(/^Buying price/).fill('24000');
  await expect(warning).toContainText('not a whole carton');
  await page.getByLabel(/^Buying price/).fill('1000');
  await expect(warning).toHaveCount(0);

  const save = page.getByRole('button', { name: 'Save product' });
  await save.click();
  await expect(warning).toContainText('You already have Bread');
  // Another name: nothing to ask.
  await page.getByLabel('Name *').fill('Bread brown');
  await expect(warning).toHaveCount(0);
  await save.click();
  await expect(page.locator('.form')).toHaveCount(0);

  // Really another one: the second tap saves.
  await page.locator('.add-product-bar').click();
  await page.getByLabel('Name *').fill('Bread');
  await page.getByLabel(/^Selling price/).fill('1500');
  await save.click();
  await expect(warning).toBeVisible();
  await save.click();
  await expect(page.locator('.form')).toHaveCount(0);

  // Restock: the price of the whole carton.
  await page.locator('.stock-row, .buy-row', { hasText: 'Bread brown' }).locator('button').or(page.locator('button.stock-row', { hasText: 'Bread brown' })).first().click();
  await page.getByPlaceholder('What you pay for one').fill('24000');
  await expect(page.locator('.sheet .form-warning')).toContainText('not a whole carton');
  await page.locator('.sheet').getByRole('button', { name: 'Close' }).click();
  await tab(page, 'Sell');
  await expect(product(page, 'Bread')).toHaveCount(3);
  expect(errors).toEqual([]);
});
