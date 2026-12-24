import { expect, test } from '@playwright/test';
import { openApp, product, tab } from './helpers';

test('sell to a walk-in for cash: change, stock and report', async ({ page }) => {
  const errors = await openApp(page);
  await expect(product(page, 'Bread')).toContainText('Only 3 left');

  await product(page, 'Bread').click();
  await product(page, 'Soda 500ml').click();
  await expect(page.locator('.cart-bar')).toContainText('2 items');
  await expect(page.locator('.cart-bar')).toContainText('7,500');
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();

  await page.getByRole('button', { name: '10,000', exact: true }).click();
  await expect(page.getByText('Change to give')).toBeVisible();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await expect(page.getByText(/Sale saved · Give change .*2,500/)).toBeVisible();

  // The cart is empty again and the stock went down by one.
  await expect(page.locator('.cart-bar')).toHaveCount(0);
  await expect(product(page, 'Bread')).toContainText('Only 2 left');

  // The sale is still there after the app is closed and opened again.
  await page.reload();
  await expect(product(page, 'Bread')).toContainText('Only 2 left');
  await tab(page, 'Report');
  await expect(page.getByText('Bread').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test('a product sold by weight: half a kilo of beans', async ({ page }) => {
  await openApp(page);
  await expect(product(page, 'Beans')).toContainText('24.5 kg');
  await product(page, 'Beans').click();
  await page.getByRole('button', { name: /^½ kg/ }).click();
  await page.getByRole('button', { name: /^Add ½ kg/ }).click();
  await expect(page.locator('.cart-bar')).toContainText('2,000');
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await expect(page.getByText(/saved/)).toBeVisible();
  await expect(product(page, 'Beans')).toContainText('24 kg');
});

test('mobile money sale needs no cash', async ({ page }) => {
  await openApp(page);
  await product(page, 'Eggs').click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: /MTN MoMo/ }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await expect(page.getByText('Sale of UGX 600 saved')).toBeVisible();
  await expect(product(page, 'Eggs')).toContainText('15 in stock');
});

test('the app closes just after Confirm: the sale is saved once, and is not still in the cart', async ({ page }) => {
  await openApp(page);
  await product(page, 'Bread').click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: 'Exact' }).click();
  // The phone stops before it could forget the cart.
  await page.evaluate(() => {
    Storage.prototype.removeItem = () => {};
  });
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  // (The product already said "Only 2 left" with one in the cart.)
  await expect(page.getByText(/Sale of .*5,500 saved/)).toBeVisible();
  await page.reload();
  await expect(product(page, 'Bread')).toContainText('Only 2 left');
  await expect(page.locator('.cart-bar')).toHaveCount(0);

  // A cart that was not paid yet is still there.
  await product(page, 'Bread').click();
  await page.reload();
  await expect(page.locator('.cart-bar')).toContainText('1 item');
});
