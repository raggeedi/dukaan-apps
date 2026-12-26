import { expect, test, type Page } from '@playwright/test';
import { openApp, product, tab } from './helpers';

// A phone closes the app in the background by itself. A new tab in the same
// browser is the app opened again: nothing kept for the old tab is there.
async function closeAndOpen(page: Page) {
  const context = page.context();
  await page.waitForTimeout(300);
  await page.close();
  const again = await context.newPage();
  await openApp(again);
  return again;
}
const cartBar = (page: Page) => page.locator('.cart-bar');

test('the phone closes the app: the cart is still there, until it is sold or emptied', async ({ page }) => {
  await openApp(page);
  await product(page, 'Bread').click();
  await product(page, 'Soda 500ml').click();
  page = await closeAndOpen(page);
  await expect(cartBar(page)).toContainText('2 items');
  await expect(cartBar(page)).toContainText('7,500');

  // Emptied: it stays empty.
  await cartBar(page).click();
  await page.getByRole('button', { name: 'Remove one' }).first().click();
  await page.getByRole('button', { name: 'Remove one' }).first().click();
  await expect(cartBar(page)).toHaveCount(0);
  page = await closeAndOpen(page);
  await expect(cartBar(page)).toHaveCount(0);

  // Sold, and the app closed before it could forget the cart: not sold twice.
  await product(page, 'Bread').click();
  await cartBar(page).click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.evaluate(() => {
    Storage.prototype.removeItem = () => {};
  });
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await expect(page.getByText(/Sale of .*5,500 saved/)).toBeVisible();
  page = await closeAndOpen(page);
  await expect(product(page, 'Bread')).toContainText('Only 2 left');
  await expect(cartBar(page)).toHaveCount(0);
});

test('a cart is not opened by another person, a day later, or in a second tab', async ({ page }) => {
  await openApp(page);
  await product(page, 'Bread').click();
  await expect(cartBar(page)).toContainText('1 item');
  const second = await page.context().newPage();
  await openApp(second);
  await expect(cartBar(second)).toHaveCount(0);
  await second.close();

  const change = (what: (kept: { who: string; at: number }) => void) =>
    page.evaluate((code) => {
      const kept = JSON.parse(localStorage.getItem('dukaan.keptCart')!);
      new Function('kept', code)(kept);
      localStorage.setItem('dukaan.keptCart', JSON.stringify(kept));
    }, `(${what.toString()})(kept)`);
  await change((kept) => (kept.at -= 13 * 3600_000));
  page = await closeAndOpen(page);
  await expect(cartBar(page)).toHaveCount(0);

  await product(page, 'Bread').click();
  await expect(cartBar(page)).toContainText('1 item');
  await page.evaluate(() => localStorage.setItem('dukaan.staffId', 'someone-else'));
  page = await closeAndOpen(page);
  await expect(cartBar(page)).toHaveCount(0);
});

test('dishes being added to a table are still for that table', async ({ page }) => {
  await openApp(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: /Shop name and type/ }).click();
  await page.getByLabel('Business type').selectOption('restaurant');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('nav')).toContainText('Menu');
  await tab(page, 'Sell');
  await product(page, 'Chapati').click();
  await page.getByRole('button', { name: 'Save, pay later' }).click();
  await page.locator('.table-grid').getByRole('button', { name: '4', exact: true }).click();
  await page.getByRole('button', { name: 'Save · Table 4' }).click();
  await page.locator('.wait-chip').first().click();
  await page.getByRole('button', { name: /Add more dishes/ }).click();
  await product(page, 'Tea').first().click();
  page = await closeAndOpen(page);
  await page.getByRole('button', { name: /Add to Table 4/ }).click();
  await expect(page.getByRole('button', { name: /^Pay UGX/ })).toBeVisible();
  await expect(page.locator('.order-lines')).toContainText('Tea');
  page = await closeAndOpen(page);
  await expect(cartBar(page)).toHaveCount(0);
});
