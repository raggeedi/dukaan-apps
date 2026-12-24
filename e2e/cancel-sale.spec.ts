import { expect, test, type Page } from '@playwright/test';
import { openApp, product, tab } from './helpers';

const num = (text: string) => Number(text.replace(/[^\d-]/g, ''));
const stockOf = async (page: Page, name: string) => {
  await tab(page, 'Sell');
  return num(await product(page, name).locator('.product-left').innerText()); // "Only 2 left"
};

async function toCheckout(page: Page, ...names: string[]) {
  await tab(page, 'Sell');
  for (const name of names) await product(page, name).click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
}
const summary = async (page: Page) => {
  await tab(page, 'Report');
  await page.getByRole('button', { name: /Today's summary/ }).click();
  // The demo shop has sales today: wait until they are counted.
  await expect(page.locator('.summary-total strong')).not.toHaveText(/^UGX\s0$/);
  await expect(page.locator('.print-area')).not.toContainText('No sales yet today');
  const total = num(await page.locator('.summary-total strong').innerText());
  const drawer = num(await page.locator('.history-row', { hasText: 'Should be in the drawer' }).locator('strong').innerText());
  const text = await page.locator('.print-area').innerText();
  await page.locator('.print-area').getByRole('button', { name: 'Close' }).click();
  return { total, drawer, text };
};

test('the owner cancels a whole cash sale: stock, drawer and total go back, then it is sold again', async ({ page }) => {
  const errors = await openApp(page);
  const stock = await stockOf(page, 'Bread');
  const before = await summary(page);
  await toCheckout(page, 'Bread');
  await page.getByRole('button', { name: '10,000', exact: true }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await expect(page.locator('.toast')).toContainText('Sale saved');
  await expect.poll(() => stockOf(page, 'Bread')).toBe(stock - 1);

  await tab(page, 'Report');
  await page.locator('.sale-row').first().click();
  const sheet = page.locator('.sale-sheet');
  await expect(sheet).toContainText('UGX 4,500'); // the change
  await sheet.getByRole('button', { name: /Cancel or return items/ }).click();
  await expect(sheet.locator('.change-box')).toContainText('UGX 5,500');
  await sheet.getByRole('button', { name: /^Cancel sale/ }).click();
  await expect(sheet).toContainText('Sale cancelled');
  await expect(sheet).toContainText(`${stock - 1} → ${stock}`);
  await sheet.getByRole('button', { name: 'Close' }).click();

  const row = page.locator('.sale-row').first();
  await expect(row).toHaveClass(/gone/);
  await expect(row).toContainText('Wrong sale');
  await expect(page.locator('.card', { hasText: 'Cancelled and returned' }).first()).toContainText('UGX 5,500');
  // It can't be cancelled twice.
  await row.click();
  await expect(sheet).toContainText('Cancelled');
  await expect(sheet.getByRole('button', { name: /Cancel or return/ })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Close' }).click();

  const after = await summary(page);
  expect([after.total, after.drawer]).toEqual([before.total, before.drawer]);
  expect(after.text).toMatch(/Given back to customers\s+−\sUGX\s5,500/);
  await expect.poll(() => stockOf(page, 'Bread')).toBe(stock);
  expect(errors).toEqual([]);
});

test('sell it again puts the same items in the cart', async ({ page }) => {
  await openApp(page);
  await toCheckout(page, 'Bread', 'Matchbox');
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await tab(page, 'Report');
  await page.locator('.sale-row').first().click();
  await page.getByRole('button', { name: /Cancel or return items/ }).click();
  await page.getByRole('button', { name: /^Cancel sale/ }).click();
  await page.getByRole('button', { name: /Sell it again/ }).click();
  await expect(page.locator('.cart-bar')).toContainText('2 items');
  await expect(page.locator('.cart-bar')).toContainText('5,700');
});

test('a client brings one item back: the credit comes off first, the rest is given back', async ({ page }) => {
  const errors = await openApp(page);
  await toCheckout(page, 'Cooking oil 1L', 'Bread'); // 14,500
  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: '+ Add new client' }).click();
  await page.getByPlaceholder('Client name').fill('Test Sahra');
  await page.getByRole('button', { name: 'Save client' }).click();
  await page.getByRole('button', { name: /MTN MoMo/ }).click();
  await page.getByRole('button', { name: 'Only part' }).click();
  await page.getByLabel('Amount they sent').fill('10000');
  await page.getByRole('button', { name: /Confirm · You demand .*4,500/ }).click();

  await tab(page, 'Report');
  await page.locator('.sale-row').first().click();
  await page.getByRole('button', { name: /Cancel or return items/ }).click();
  const sheet = page.locator('.sale-sheet');
  await sheet.getByRole('button', { name: 'Some items' }).click();
  await expect(sheet.locator('.danger-fill')).toBeDisabled();
  await sheet.getByRole('button', { name: 'More Cooking oil 1L' }).click();
  await sheet.getByRole('button', { name: /Customer brought it back/ }).click();
  await expect(sheet.locator('.paid-split')).toContainText(/Taken off the credit\s*UGX 4,500/);
  await expect(sheet.locator('.paid-split')).toContainText(/Give back\s*UGX 4,500/);
  await expect(sheet.locator('.pay-method.active')).toContainText('MTN MoMo');
  await sheet.getByRole('button', { name: /Return 1 item · UGX 9,000/ }).click();
  await expect(sheet).toContainText('Items taken back');
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.sale-row').first()).toContainText('Brought back: 1× Cooking oil 1L · −UGX 9,000');
  // Nothing is owed on it any more, and it comes to what is left.
  await expect(page.locator('.sale-row').first()).not.toContainText('you demand');
  await expect(page.locator('.sale-row > strong').first()).toHaveText(/UGX\s14,500UGX\s5,500/);
  await expect(page.locator('.card', { hasText: 'Who made those sales' })).toContainText('1 time');

  await tab(page, 'Credit');
  await page.getByRole('button', { name: 'All clients' }).click();
  await page.locator('.stock-row', { hasText: 'Test Sahra' }).click();
  await expect(page.locator('.sheet .change-box').first()).toContainText('Clear');
  const entry = page.locator('.history-entry').first();
  await expect(entry).toContainText('Brought back');
  await expect(entry).toContainText('Returned UGX 9,000');
  await expect(entry).toContainText('Given back UGX 4,500 · MTN MoMo');
  expect(errors).toEqual([]);
});

test('an item written by mistake on a credit sale: nothing owed, and the same words everywhere', async ({ page }) => {
  const errors = await openApp(page);
  await toCheckout(page, 'Cooking oil 1L', 'Bread'); // 14,500
  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: '+ Add new client' }).click();
  await page.getByPlaceholder('Client name').fill('Test Hodan');
  await page.getByRole('button', { name: 'Save client' }).click();
  for (const k of ['5', '5', '0', '0']) await page.locator('.keypad').getByRole('button', { name: k, exact: true }).click();
  await page.getByRole('button', { name: /Confirm · You demand .*9,000/ }).click();

  await tab(page, 'Report');
  const row = page.locator('.sale-row').first();
  await expect(row).toContainText('paid UGX 5,500 · you demand UGX 9,000');
  await row.click();
  await page.getByRole('button', { name: /Cancel or return items/ }).click();
  const sheet = page.locator('.sale-sheet');
  await sheet.getByRole('button', { name: 'Some items' }).click();
  await sheet.getByRole('button', { name: 'More Cooking oil 1L' }).click();
  await sheet.getByRole('button', { name: /Wrong sale/ }).click();
  await sheet.getByRole('button', { name: /Return 1 item · UGX 9,000/ }).click();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(row).toContainText('Wrong sale: 1× Cooking oil 1L · −UGX 9,000');
  await expect(row).not.toContainText('you demand');
  await expect(row).not.toContainText('Brought back');
  await row.click();
  await expect(sheet).toContainText(/New total\s*UGX 5,500/);
  await sheet.getByRole('button', { name: 'Close' }).click();

  await tab(page, 'Credit');
  await page.getByRole('button', { name: 'All clients' }).click();
  await page.locator('.stock-row', { hasText: 'Test Hodan' }).click();
  await expect(page.locator('.sheet .change-box').first()).toContainText('Clear');
  await expect(page.locator('.history-entry').first()).toContainText('Wrong sale');
  await expect(page.locator('.history-entry').first()).toContainText('Left after this: UGX 0');
  expect(errors).toEqual([]);
});

test('a cashier can only ask; the owner sees it on the Report', async ({ page }) => {
  await openApp(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: /Staff/ }).click();
  await page.getByPlaceholder('Name', { exact: true }).fill('Test Amina');
  await page.getByPlaceholder('PIN', { exact: true }).fill('4321');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: /Switch user/ }).click();
  await page.locator('.client-row', { hasText: 'Test Amina' }).click();
  await page.locator('.pin-input').fill('4321');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await toCheckout(page, 'Bread');
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();

  await tab(page, 'Report');
  await page.locator('.sale-row').first().click();
  await expect(page.getByRole('button', { name: /Cancel or return/ })).toHaveCount(0);
  await page.getByPlaceholder(/Say what is wrong/).fill('I wrote this sale twice');
  await page.getByRole('button', { name: /Ask the owner/ }).click();
  await expect(page.locator('.sale-row').first()).toContainText('Asked to cancel');
  await expect(page.locator('.ask-card')).toHaveCount(0);

  await tab(page, 'More');
  await page.getByRole('button', { name: /Switch user/ }).click();
  await page.locator('.client-row', { hasText: 'Owner' }).click();
  await tab(page, 'Report');
  const card = page.locator('.ask-card');
  await expect(card).toContainText('Test Amina asks to cancel a sale');
  await expect(card).toContainText('I wrote this sale twice');
  await card.getByRole('button', { name: 'Open sale' }).click();
  await page.getByRole('button', { name: /Cancel or return items/ }).click();
  await page.getByRole('button', { name: /^Cancel sale/ }).click();
  await page.locator('.sale-sheet').getByRole('button', { name: 'Close' }).click();
  await expect(card).toHaveCount(0);
  await expect(page.locator('.card', { hasText: 'Who made those sales' })).toContainText('Test Amina');
});

test('a sale without a buying price: the day summary says it is not in the profit', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Stock');
  await page.getByRole('button', { name: /Add product|New product/ }).first().click();
  await page.getByLabel('Name').fill('Test Mystery');
  await page.getByLabel('Selling price').fill('7000');
  await page.getByRole('button', { name: 'Save product' }).click();
  const before = Number(/(\d+) items? sold had no buying price/.exec((await summary(page)).text)?.[1] ?? 0);
  await toCheckout(page, 'Test Mystery');
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await expect(page.locator('.toast')).toContainText(/saved/);
  await expect.poll(async () => (await summary(page)).text).toMatch(new RegExp(`\\b${before + 1} items? sold had no buying price`));
});
