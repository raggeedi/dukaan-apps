import { expect, test } from '@playwright/test';
import { openApp, product, tab } from './helpers';

test('a space after the name, as a phone’s keyboard adds, still finds products and clients', async ({ page }) => {
  await openApp(page);
  await page.getByPlaceholder('Name or barcode').fill('Bread ');
  await expect(product(page, 'Bread')).toBeVisible();
  await tab(page, 'Stock');
  await page.getByPlaceholder('Name or barcode').fill('Bread ');
  await expect(page.locator('.stock-row, .buy-row').filter({ hasText: 'Bread' })).toHaveCount(1);

  await tab(page, 'Credit');
  await page.getByRole('button', { name: 'New client' }).click();
  await page.locator('.sheet input').first().fill('Test Amina');
  await page.locator('.sheet input').nth(1).fill('0772 555 123');
  await page.getByRole('button', { name: 'Save client' }).click();
  await tab(page, 'Sell');
  await page.getByPlaceholder('Name or barcode').fill('');
  await product(page, 'Bread').click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: 'Client', exact: false }).first().click();
  const search = page.getByPlaceholder('Search name or phone');
  for (const typed of ['test amina ', '0772555123', '0772 555 ']) {
    await search.fill(typed);
    await expect(page.locator('.client-row')).toHaveText([/Test Amina/]);
  }
  await search.fill('nobody ');
  await expect(page.locator('.client-row')).toHaveCount(0);
});

test('how many pieces is typed in the cart; a scan there is the next product', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const errors = await openApp(page);
  await product(page, 'Bread').click();
  await page.locator('.cart-bar').click();
  const box = page.locator('.cart-line', { hasText: 'Bread' }).getByLabel('How many');
  await box.fill('48');
  await expect(page.locator('.cart-total')).toContainText('264,000');
  await page.screenshot({ path: 'test-results/cart-qty.png' });
  // Emptied and left: it stays as it was.
  await box.fill('');
  await box.blur();
  await expect(box).toHaveValue('48');
  await page.getByRole('button', { name: 'Remove one' }).click();
  await expect(box).toHaveValue('47');
  // The scanner types into the box: how many stays, and the new code is asked about.
  await box.focus();
  await page.keyboard.type('6009876543210', { delay: 5 });
  await page.keyboard.press('Enter');
  await expect(page.getByText('New barcode 6009876543210')).toBeVisible();
  await page.locator('.sheet.form').getByRole('button', { name: 'Cancel' }).click();
  await expect(box).toHaveValue('47');
  expect(errors).toEqual([]);
});

test('zeros tapped by mistake can’t make an amount the online database refuses', async ({ page }) => {
  await openApp(page);
  await product(page, 'Bread').click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: '5', exact: true }).click();
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: '000', exact: true }).click();
  await expect(page.locator('.cash-display strong')).toHaveText(/500,000,000$/);
});
