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

  // A typo (more than she owes) is pointed out before saving.
  await page.getByPlaceholder('Amount paid').fill('40000');
  await expect(page.getByText(/more than you demand. .*36,000 will be kept/)).toBeVisible();

  // She pays 1,500 back.
  await page.getByPlaceholder('Amount paid').fill('1500');
  await expect(page.getByText(/more than you demand/)).toHaveCount(0);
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

  // What "Sold on credit" says before (the demo shop has its own sales).
  await page.getByRole('button', { name: 'Back to cart' }).click();
  await page.getByRole('button', { name: 'Close' }).click();
  await tab(page, 'Report');
  const creditBefore = await page.locator('.kpi.credit strong').textContent();
  await tab(page, 'Sell');
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: /Test Omar/ }).click();

  // He pays the 700 left. His own money is used, so he owes nothing.
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await expect(page.getByText(/Sale of .*5,500 saved/)).toBeVisible();

  // The Report does not call his own money "sold on credit" or say he owes it.
  await tab(page, 'Report');
  await expect(page.locator('.kpi.credit strong')).toHaveText(creditBefore ?? '');
  const sale = page.locator('.history-row', { hasText: 'Test Omar' }).first();
  await expect(sale).toContainText('5,500');
  await expect(sale).not.toContainText(/you demand|on credit/);

  // His page: the money he left was used, the book is clear, nothing owed.
  await tab(page, 'Credit');
  await page.getByRole('button', { name: 'All clients' }).click();
  await page.locator('.stock-row', { hasText: 'Test Omar' }).click();
  await expect(page.locator('.sheet .change-box').first()).toContainText('Clear');
  const used = page.locator('.history-entry', { hasText: 'Used the money they left' });
  await expect(used).toContainText(/Bill .*5,500/);
  await expect(used).toContainText(/Paid .*700 · Cash/);
  await expect(used).not.toContainText('You demand');
  await expect(used).toContainText(/Left after this: .*0/);
});

test('a client with money left pays less than the rest: only the new part is owed', async ({ page }) => {
  await openApp(page);
  // Leaves 1,000 with the shop.
  await product(page, 'Matchbox').click(); // 200
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: '+ Add new client' }).click();
  await page.getByPlaceholder('Client name').fill('Test Ali');
  await page.getByRole('button', { name: 'Save client' }).click();
  for (const k of ['1', '2', '0', '0']) await page.locator('.keypad').getByRole('button', { name: k, exact: true }).click();
  await page.getByRole('button', { name: /Confirm · Client demands .*1,000/ }).click();
  await expect(page.getByText(/Client demands .*1,000/)).toBeVisible();

  // Buys bread (5,500): 1,000 of his money is used, he pays 2,000, owes 2,500.
  await product(page, 'Bread').click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: /Test Ali/ }).click();
  for (const k of ['2', '0', '0', '0']) await page.locator('.keypad').getByRole('button', { name: k, exact: true }).click();
  await page.getByRole('button', { name: /Confirm · You demand .*2,500/ }).click();
  await expect(page.getByText(/Sale saved · You demand .*2,500/)).toBeVisible();

  await tab(page, 'Report');
  await expect(page.locator('.history-row', { hasText: 'Test Ali' }).filter({ hasText: 'Bread' })).toContainText(/paid .*3,000 · you demand .*2,500/);

  await tab(page, 'Credit');
  const row = page.locator('.stock-row', { hasText: 'Test Ali' });
  await expect(row).toContainText('2,500');
  await row.click();
  const owed = page.locator('.history-entry', { hasText: 'Bought on credit' }).first();
  await expect(owed).toContainText(/You demand .*2,500/);
  await expect(page.locator('.history-entry', { hasText: 'Used the money they left' })).toContainText('1,000');
  // Newest first: what he owes is on top, his own money used just below it.
  await expect(page.locator('.history-entry').nth(0)).toContainText('Bought on credit');
  await expect(page.locator('.history-entry').nth(0)).toContainText(/Left after this: .*2,500/);
  await expect(page.locator('.history-entry').nth(1)).toContainText('Used the money they left');
  await expect(page.locator('.history-entry').nth(1)).toContainText(/Left after this: .*0$/);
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
  await expect(entry).toContainText(/You demand .*3,000/);
  await expect(entry).toContainText(/Left after this: .*3,000/);
  await page.getByRole('button', { name: 'Close' }).click();

  // The Report: the sale says how much came and how much is owed.
  await tab(page, 'Report');
  await expect(page.locator('.history-row', { hasText: 'Test Asha' })).toContainText(/paid .*6,000 · you demand .*3,000/);
  expect(errors).toEqual([]);
});

test('the owner gives back money a client left, and fixes their phone', async ({ page }) => {
  const errors = await openApp(page);
  await product(page, 'Matchbox').click(); // 200
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: '+ Add new client' }).click();
  await page.getByPlaceholder('Client name').fill('Test Nuur');
  await page.getByPlaceholder('Phone (optional)').fill('0700000001');
  await page.getByRole('button', { name: 'Save client' }).click();
  await page.getByRole('button', { name: '5,000', exact: true }).click();
  await page.getByRole('button', { name: /Confirm · Client demands .*4,800/ }).click();
  await expect(page.getByText(/Client demands .*4,800/)).toBeVisible();

  await tab(page, 'Credit');
  await page.locator('.stock-row', { hasText: 'Test Nuur' }).click();

  // Give back 3,000 of the 4,800 in cash.
  await page.getByPlaceholder('Amount given back').fill('3000');
  await page.getByRole('button', { name: /Give back · .*3,000/ }).click();
  await expect(page.locator('.sheet .change-box').first()).toContainText('1,800');
  await expect(page.locator('.history-entry', { hasText: 'Given back · Cash' })).toContainText('3,000');

  // More than the shop holds can't be given.
  await page.getByPlaceholder('Amount given back').fill('9000');
  await expect(page.getByText(/only holds .*1,800/)).toBeVisible();

  // Fix the phone number.
  await page.getByRole('button', { name: /Edit/ }).click();
  await page.getByPlaceholder('Phone (optional)').fill('0700999888');
  await page.getByRole('button', { name: 'Save client' }).click();
  await expect(page.locator('.sheet')).toContainText('0700999888');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.stock-row', { hasText: 'Test Nuur' })).toContainText('0700999888');
  expect(errors).toEqual([]);
});

test('a client added by mistake can be deleted, but not one with history', async ({ page }) => {
  const errors = await openApp(page);
  await tab(page, 'Credit');
  await page.getByRole('button', { name: '+ New client' }).click();
  await page.getByLabel('Name').fill('Test Double');
  await page.getByRole('button', { name: 'Save client' }).click();
  await page.getByRole('button', { name: 'All clients' }).click();
  await page.locator('.stock-row', { hasText: 'Test Double' }).click();
  await page.getByRole('button', { name: /Edit/ }).click();
  await page.getByRole('button', { name: /Delete client/ }).click();
  await page.getByRole('button', { name: /Yes, delete Test Double/ }).click();
  await expect(page.locator('.stock-row', { hasText: 'Test Double' })).toHaveCount(0);

  // A client with sales has no Delete.
  await page.locator('.stock-row', { hasText: 'Sarah Nakato' }).click();
  await page.getByRole('button', { name: /Edit/ }).click();
  await expect(page.getByRole('button', { name: /Delete client/ })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('searching the book keeps the totals and finds a client who owes nothing', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Credit');
  await page.getByRole('button', { name: /New client/ }).click();
  await page.locator('.sheet input').first().fill('Zahra Clear');
  await page.locator('.sheet input').nth(1).fill('0700 555 666');
  await page.getByRole('button', { name: 'Save client' }).click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  const totals = await page.locator('.today').innerText();
  for (const words of ['zahra', '0700555']) {
    await page.locator('.search').fill(words);
    await expect(page.locator('.stock-row')).toHaveCount(1);
    await expect(page.locator('.stock-row')).toContainText('Zahra Clear');
    expect(await page.locator('.today').innerText()).toBe(totals);
  }
  await page.locator('.search').fill('nobody here');
  await expect(page.getByText('No client found.')).toBeVisible();
});

test('a shilling shop: paying All in dollars clears the debt to the last shilling', async ({ page }) => {
  await openApp(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: /Money and payments/ }).click();
  await page.locator('.pick-row').first().click();
  await page.locator('.country-list button', { hasText: 'Somalia' }).click();
  await page.locator('.pick-row').nth(1).click();
  await page.locator('.radio-list button', { hasText: 'Somali shilling' }).click();
  await page.getByRole('button', { name: 'Keep the same numbers' }).click();
  await page.locator('.rate-row input').last().fill('26000');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.money-summary')).toContainText('Somali shilling');

  await tab(page, 'Sell');
  await product(page, 'Bread').click(); // Sh.So 5,500 = $0.21, and $0.21 = Sh.So 5,460
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: '+ Add new client' }).click();
  await page.getByPlaceholder('Client name').fill('Test Idil');
  await page.getByRole('button', { name: 'Save client' }).click();
  await page.getByRole('button', { name: '0', exact: true }).click();
  await page.getByRole('button', { name: /Confirm · You demand .*5,500/ }).click();

  await tab(page, 'Credit');
  await page.locator('.stock-row', { hasText: 'Test Idil' }).click();
  await page.locator('.segmented.cur button', { hasText: 'Dollar' }).click();
  await page.locator('.sheet').getByRole('button', { name: 'All', exact: true }).click();
  await expect(page.getByPlaceholder('Amount paid')).toHaveValue('0.21');
  await page.getByRole('button', { name: /Save payment · .*5,500/ }).click();
  await expect(page.locator('.sheet .change-box').first()).toContainText('Clear');
});

test('checkout: the chosen client stays on the screen, and can take it all on credit', async ({ page }) => {
  await openApp(page);
  await product(page, 'Bread').click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: /Client/ }).click();
  await page.locator('.client-row', { hasText: 'Grace Atim' }).click();
  // Looking for someone else: the sale still goes to Grace, so Grace is shown.
  await page.locator('.sheet input[type=search]').fill('Musa');
  await expect(page.locator('.client-row')).toHaveCount(2);
  await expect(page.locator('.client-row.selected')).toContainText('Grace Atim');
  await page.getByRole('button', { name: 'Pays nothing now, all on credit' }).click();
  await page.getByRole('button', { name: /Confirm · You demand .*5,500/ }).click();
  await expect(page.locator('.toast')).toContainText('You demand UGX 5,500');
});

test('a part typed for phone money is forgotten when the client’s own money pays it all', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Credit');
  const row = page.locator('.stock-row', { hasText: 'Grace Atim' });
  await page.getByRole('button', { name: 'All clients' }).click();
  await row.click();
  await page.getByPlaceholder('Amount paid').fill('500000'); // far more than they owe
  await page.getByRole('button', { name: /Save payment/ }).click();
  await expect(page.locator('.sheet .change-box').first()).toContainText('Client demands');
  const held = Number((await page.locator('.sheet .change-box strong').first().innerText()).replace(/\D/g, ''));
  await page.locator('.sheet').getByRole('button', { name: 'Close' }).click();

  await tab(page, 'Sell');
  await product(page, 'Bread').click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.locator('.sheet').getByRole('button', { name: /MTN MoMo/ }).click();
  await page.getByRole('button', { name: 'Only part' }).click();
  await page.locator('.part-sent input').fill('100');
  await page.getByRole('button', { name: /Client/ }).click();
  await page.locator('.client-row', { hasText: 'Grace Atim' }).click();
  await expect(page.locator('.sheet')).toContainText('Left to pay now: UGX 0');
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await expect(page.locator('.toast')).toContainText('Sale of UGX 5,500 saved');
  await tab(page, 'Credit');
  await row.click();
  await expect(page.locator('.sheet .change-box strong').first()).toHaveText(`UGX ${(held - 5500).toLocaleString('en-US')}`);
});
