import { expect, test, type Page } from '@playwright/test';
import { openApp, product, tab } from './helpers';

// One bill paid by mobile money and cash together (Checkout).
const num = (text: string) => Number(text.replace(/[^\d-]/g, ''));

// Cooking oil 9,000 + Bread 5,500 = 14,500.
async function toCheckout(page: Page) {
  await tab(page, 'Sell');
  for (const name of ['Cooking oil 1L', 'Bread']) await product(page, name).click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
}
const together = (page: Page) => page.getByRole('button', { name: 'Cash and mobile money together' });
const sent = (page: Page) => page.getByLabel('Amount they sent');
async function moneyIn(page: Page) {
  await tab(page, 'Report');
  const row = (name: string) => page.locator('.card', { hasText: 'Money in by method' }).locator('.method-row', { hasText: name }).locator('strong');
  await expect(row('Cash')).not.toHaveText(/^UGX\s0$/); // the demo shop has sales today
  return { cash: num(await row('Cash').innerText()), momo: num(await row('MTN MoMo').innerText()) };
}

test('a walk-in pays part by MoMo and the rest in cash; the owner cancels it', async ({ page }) => {
  const errors = await openApp(page);
  const before = await moneyIn(page);
  await toCheckout(page);
  await together(page).click();
  const confirm = page.getByRole('button', { name: /^Confirm/ });
  await expect(confirm).toBeDisabled();
  // The whole bill by phone is not a split.
  await sent(page).fill('14500');
  await expect(page.getByText('That is the whole bill. Choose only MTN MoMo.')).toBeVisible();
  await expect(confirm).toBeDisabled();
  await sent(page).fill('10000');
  await expect(page.locator('.change-box')).toContainText('4,500');
  // Not enough cash: a walk-in must pay it all.
  await page.locator('.keypad').getByRole('button', { name: '4', exact: true }).click();
  await page.locator('.keypad').getByRole('button', { name: '000' }).click();
  await expect(page.locator('.change-box.short')).toContainText('500');
  await expect(confirm).toBeDisabled();
  await page.getByRole('button', { name: '5,000', exact: true }).click();
  await expect(page.locator('.paid-split')).toHaveText(/MTN MoMo.*10,000.*Cash.*5,000.*Change to give.*500/);
  await expect(confirm).toHaveText(/14,500/);
  await confirm.click();
  await expect(page.locator('.toast')).toContainText(/Give change UGX\s500/);

  expect(await moneyIn(page)).toEqual({ cash: before.cash + 4500, momo: before.momo + 10000 });
  const row = page.locator('.sale-row').first();
  await expect(row).toContainText('MTN MoMo 10,000 + Cash 4,500');
  await row.click();
  const sheet = page.locator('.sale-sheet');
  await expect(sheet.locator('.sale-box').first()).toHaveText(/MTN MoMo.*10,000.*Cash.*5,000.*Change given.*500/);
  await sheet.getByRole('button', { name: /Cancel or return items/ }).click();
  await expect(sheet.locator('.paid-split')).toHaveText(/Give back · MTN MoMo.*10,000.*Give back · Cash.*4,500/);
  await sheet.getByRole('button', { name: 'All in cash' }).click();
  await expect(sheet.locator('.paid-split')).toHaveText(/^Give back · CashUGX\s14,500$/);
  await sheet.getByRole('button', { name: 'The way they paid' }).click();
  await sheet.getByRole('button', { name: /^Cancel sale/ }).click();
  await expect(sheet).toContainText('Sale cancelled');
  await expect(sheet.locator('.sale-box')).toHaveText(/Give back · MTN MoMo.*10,000.*Give back · Cash.*4,500/);
  await sheet.getByRole('button', { name: 'Close' }).click();
  expect(await moneyIn(page)).toEqual(before);
  expect(errors).toEqual([]);
});

test('a client pays less both ways: you demand the rest', async ({ page }) => {
  await openApp(page);
  await toCheckout(page);
  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: /Sarah Nakato/ }).click();
  await together(page).click();
  await page.getByRole('button', { name: /Airtel Money/ }).last().click();
  await sent(page).fill('8000');
  await page.locator('.keypad').getByRole('button', { name: '4', exact: true }).click();
  await page.locator('.keypad').getByRole('button', { name: '000' }).click();
  await expect(page.locator('.paid-split')).toHaveText(/Airtel Money.*8,000.*Cash.*4,000.*You demand.*2,500/);
  await page.getByRole('button', { name: /Confirm · You demand .*2,500/ }).click();
  await expect(page.locator('.toast')).toContainText(/You demand UGX\s2,500/);
  await tab(page, 'Credit');
  await page.locator('.stock-row', { hasText: 'Sarah Nakato' }).click();
  await expect(page.locator('.bill-pills').first()).toHaveText(/Bill UGX\s14,500Paid UGX\s8,000 · Airtel MoneyPaid UGX\s4,000 · CashYou demand UGX\s2,500/);
});

test('dollar shop: part by Zaad in dollars, the cash in shillings', async ({ page }) => {
  await openApp(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: /Money and payments/ }).click();
  await page.locator('.pick-row').first().click();
  await page.locator('.country-list button', { hasText: 'Somaliland' }).click();
  await page.locator('.rate-row input').first().fill('3700');
  await page.locator('.rate-row input').last().fill('8500');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.money-summary')).toContainText('US dollar');
  await toCheckout(page); // $2.43 + $1.49 = $3.92
  await together(page).click();
  await expect(page.getByText('Pays in which money?')).toHaveCount(0);
  await page.getByRole('button', { name: /Zaad/ }).last().click();
  await sent(page).fill('2.92');
  await expect(page.getByText('Cash in which money?')).toBeVisible();
  await page.locator('.segmented.cur button').nth(1).click();
  await page.getByRole('button', { name: '10,000', exact: true }).click();
  await expect(page.locator('.paid-split')).toHaveText(/Zaad.*2\.92.*Cash.*10,000.*Change to give.*1,500/);
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await expect(page.locator('.toast')).toContainText(/Give change Sh\.SL\s1,500/);
  await tab(page, 'Report');
  const row = page.locator('.sale-row').first();
  await expect(row).toContainText('Zaad 2.92 + Cash 1.00');
  await row.click();
  await expect(page.locator('.sale-box').first()).toHaveText(/Zaad.*2\.92.*Cash.*Sh\.SL\s10,000.*Change given.*Sh\.SL\s1,500/);
  await page.getByRole('button', { name: /Cancel or return items/ }).click();
  await expect(page.locator('.paid-split')).toHaveText(/Zaad\$2\.92.*Cash.*Sh\.SL\s8,500/);
});
