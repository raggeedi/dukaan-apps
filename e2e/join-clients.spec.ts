import { expect, test, type Page } from '@playwright/test';
import { openApp, product, tab } from './helpers';

async function onCredit(page: Page, name: string, isNew: boolean) {
  await tab(page, 'Sell');
  await product(page, 'Bread').click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: /Client$/ }).click();
  if (isNew) {
    await page.getByRole('button', { name: '+ Add new client' }).click();
    await page.getByPlaceholder('Client name').fill(name);
    await page.getByRole('button', { name: 'Save client' }).click();
  }
  await expect(page.locator('.client-row.selected')).toContainText(name);
  await page.getByRole('button', { name: /on credit/i }).last().click();
  await page.locator('.sheet .primary-button').last().click();
  await expect(page.locator('.toast')).toContainText('You demand');
}

test('the owner joins a client who was added twice', async ({ page }) => {
  const errors = await openApp(page);
  await onCredit(page, 'Zahra One', true);
  await onCredit(page, 'Zahra Two', true);
  await tab(page, 'Credit');
  await expect(page.locator('.today strong').first()).not.toHaveText(/^UGX\s0$/);
  const total = await page.locator('.today strong').first().innerText();
  await page.locator('.stock-row', { hasText: 'Zahra One' }).click();
  await page.getByRole('button', { name: /Edit/ }).click();
  await page.getByRole('button', { name: /Added twice/ }).click();
  const sheet = page.locator('.sheet').last();
  await sheet.getByPlaceholder('Search name or phone').fill('zahra ');
  await sheet.locator('.client-row').click();
  await expect(sheet.locator('.change-box')).toContainText('UGX 11,000');
  await expect(sheet).toContainText('Both have the same amount');
  // The phone's Back closes only the top page.
  await page.goBack();
  await expect(page.locator('.sheet')).toHaveCount(1);
  await page.getByRole('button', { name: /Added twice/ }).click();
  await sheet.locator('.client-row', { hasText: 'Zahra Two' }).click();
  await sheet.getByRole('button', { name: /Join them/ }).click();

  // One page with both sales; the other one is gone from every list.
  await expect(page.locator('.sheet')).toHaveCount(1);
  await expect(page.locator('.sheet .change-box').first()).toContainText('UGX 11,000');
  await expect(page.locator('.history-entry')).toHaveCount(2);
  await page.locator('.sheet').getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.today strong').first()).toHaveText(total);
  await page.getByRole('button', { name: 'All clients' }).click();
  await expect(page.locator('.stock-row', { hasText: 'Zahra' })).toHaveCount(1);
  await tab(page, 'Report');
  await expect(page.locator('.sale-row', { hasText: 'Zahra One' })).toHaveCount(2);
  expect(errors).toEqual([]);
});
