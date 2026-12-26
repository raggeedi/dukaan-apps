import { expect, test } from '@playwright/test';
import { cashGiven, openApp, product, tab } from './helpers';

// Someone who has never seen the app: the places where they got stuck.

test('stock: only the owner sees Edit, and a worker is told why it is not there', async ({ page }) => {
  await openApp(page);
  const sheet = page.locator('.sheet');
  const why = sheet.getByText('Only the owner can change the name and the price.');
  await tab(page, 'Stock');
  await page.locator('.stock-row').first().click();
  await expect(sheet.getByRole('button', { name: 'Edit' })).toBeVisible();
  await expect(sheet.getByText(/What you pay for|Buying price/).first()).toBeVisible();
  await expect(why).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Close' }).click();

  await tab(page, 'More');
  await page.getByRole('button', { name: /Staff/ }).click();
  await page.getByPlaceholder('Name', { exact: true }).fill('Test Amina');
  await page.getByPlaceholder('PIN', { exact: true }).fill('4321');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('.history-row', { hasText: 'Test Amina' })).toBeVisible();
  await page.getByRole('button', { name: /Switch user/ }).click();
  await page.locator('.client-row', { hasText: 'Test Amina' }).click();
  await page.locator('.pin-input').fill('4321');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await tab(page, 'Stock');
  await page.locator('.stock-row').first().click();
  await expect(sheet.getByRole('button', { name: 'Edit' })).toHaveCount(0);
  await expect(why).toContainText('Tap More, then Switch user.');
  // The stock itself can be changed by a worker too.
  await expect(sheet.getByRole('button', { name: /^Set (count|weight)$/ })).toBeVisible();
});

test('a grey button at Checkout says what is missing', async ({ page }) => {
  await openApp(page);
  await product(page, 'Cooking oil 1L').click(); // 9,000
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  const confirm = page.locator('.pay-foot .primary-button');
  await expect(confirm).toHaveText('Type the cash given');
  await expect(confirm).toBeDisabled();
  await cashGiven(page).fill('5000');
  await expect(confirm).toHaveText('Still short UGX 4,000');
  await page.getByRole('button', { name: /Client$/ }).click();
  await expect(confirm).toHaveText('Choose the client');
  await page.getByRole('button', { name: '+ Add new client' }).click();
  await expect(confirm).toHaveText('Save the client first');
  await page.locator('.client-picker').getByRole('button', { name: 'Cancel' }).click();
  await page.locator('.client-row').first().click();
  await expect(confirm).toBeEnabled();
  await expect(confirm).toContainText('You demand');
  await page.getByRole('button', { name: 'Cash and mobile money together' }).click();
  await expect(confirm).toHaveText(/^Type what came by /);
  await expect(confirm).toBeDisabled();
  await page.getByRole('button', { name: /Walk-in/ }).click();
  await page.locator('.pay-method', { hasText: 'Cash' }).first().click();
  await page.getByRole('button', { name: 'Exact' }).click();
  await expect(confirm).toHaveText(/^Confirm payment/);
  await expect(confirm).toBeEnabled();
});

test('a new product: the grey button says what is missing', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Stock');
  await page.locator('.add-product-bar').click();
  const save = page.locator('.sheet button[type=submit]');
  await expect(save).toHaveText('Write the name');
  await page.getByPlaceholder('e.g. Rice 1kg packet').fill('Test candles');
  await expect(save).toHaveText('Write the price');
  await page.getByLabel(/^Selling price/).fill('500');
  await expect(save).toHaveText('Save product');
  await expect(save).toBeEnabled();
});

test('a PIN typed for one person is not left in the box for another', async ({ page }) => {
  await openApp(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: /Staff/ }).click();
  await page.getByPlaceholder('Name', { exact: true }).fill('Test Amina');
  await page.getByPlaceholder('PIN', { exact: true }).fill('4321');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.locator('.history-row', { hasText: 'Test Amina' }).getByRole('button', { name: 'PIN' }).click();
  await page.getByPlaceholder('New PIN for Test Amina').fill('1111');
  await page.locator('.history-row', { hasText: 'Owner: sees everything' }).getByRole('button', { name: /PIN/ }).click();
  await expect(page.getByPlaceholder('New PIN for Owner')).toHaveValue('');
});
