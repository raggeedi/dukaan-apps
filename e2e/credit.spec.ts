import { expect, test } from '@playwright/test';
import { openApp, product, tab } from './helpers';

test('a new client pays part, the rest goes in the book, then pays it back', async ({ page }) => {
  const errors = await openApp(page);
  await product(page, 'Cooking oil 1L').click(); // 9,000
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();

  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: '+ Add new client' }).click();
  await page.getByPlaceholder('Client name').fill('Test Halima');
  await page.getByPlaceholder('Phone (optional)').fill('0700123456');
  await page.getByRole('button', { name: 'Save client' }).click();

  await page.getByRole('button', { name: '5,000', exact: true }).click();
  await page.getByRole('button', { name: /Confirm · You demand .*4,000/ }).click();
  await expect(page.getByText(/Sale saved · You demand .*4,000/)).toBeVisible();

  // The book shows what she owes.
  await tab(page, 'Credit');
  const row = page.locator('.stock-row', { hasText: 'Test Halima' });
  await expect(row).toContainText('4,000');
  await row.click();

  // She pays 1,500 back.
  await page.getByPlaceholder('Amount paid').fill('1500');
  await page.getByRole('button', { name: /Save payment/ }).click();
  await expect(page.locator('.sheet')).toContainText('2,500');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.stock-row', { hasText: 'Test Halima' })).toContainText('2,500');

  // Still right after closing and opening the app.
  await page.reload();
  await tab(page, 'Credit');
  await expect(page.locator('.stock-row', { hasText: 'Test Halima' })).toContainText('2,500');
  expect(errors).toEqual([]);
});

test('a client who pays too much leaves money with the shop for next time', async ({ page }) => {
  await openApp(page);
  await product(page, 'Matchbox').click(); // 200
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: '+ Add new client' }).click();
  await page.getByPlaceholder('Client name').fill('Test Omar');
  await page.getByRole('button', { name: 'Save client' }).click();
  await page.getByRole('button', { name: '5,000', exact: true }).click();
  await page.getByRole('button', { name: 'Keep in book' }).click();
  await page.getByRole('button', { name: /Confirm · Client demands .*4,800/ }).click();
  await expect(page.getByText(/Client demands .*4,800/)).toBeVisible();

  // Next purchase uses that money first.
  await product(page, 'Bread').click(); // 5,500
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: /Test Omar/ }).click();
  await expect(page.getByText(/Left to pay now: .*700/)).toBeVisible();
});

test('a client pays only part by phone money: the book shows the bill, what came and what is left', async ({ page }) => {
  const errors = await openApp(page);
  await product(page, 'Cooking oil 1L').click(); // 9,000
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: '+ Add new client' }).click();
  await page.getByPlaceholder('Client name').fill('Test Asha');
  await page.getByRole('button', { name: 'Save client' }).click();

  await page.getByRole('button', { name: /MTN MoMo/ }).click();
  await page.getByRole('button', { name: 'Only part' }).click();
  await page.getByLabel('Amount they sent').fill('6000');
  await expect(page.locator('.paid-split')).toContainText(/Paid now · MTN MoMo.*6,000/);
  await expect(page.locator('.paid-split')).toContainText(/You demand.*3,000/);
  await page.getByRole('button', { name: /Confirm · You demand .*3,000/ }).click();
  await expect(page.getByText(/Sale saved · You demand .*3,000/)).toBeVisible();

  // The client's page: the bill, what she paid then and how, and what is left.
  await tab(page, 'Credit');
  await page.locator('.stock-row', { hasText: 'Test Asha' }).click();
  const entry = page.locator('.history-entry').first();
  await expect(entry).toContainText(/Bill .*9,000/);
  await expect(entry).toContainText(/Paid .*6,000 · MTN MoMo/);
  await expect(entry).toContainText(/Owes .*3,000/);
  await expect(entry).toContainText(/Left after this: .*3,000/);
  await page.getByRole('button', { name: 'Close' }).click();

  // The Report: the sale says how much came and how much is owed.
  await tab(page, 'Report');
  await expect(page.locator('.history-row', { hasText: 'Test Asha' })).toContainText(/paid .*6,000 · owes .*3,000/);
  expect(errors).toEqual([]);
});
