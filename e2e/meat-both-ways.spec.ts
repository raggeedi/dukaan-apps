import { expect, test, type Page } from '@playwright/test';
import { product, tab } from './helpers';

// A meat shop: goat without stock; chicken, fish and milk with their own.
async function meatShop(page: Page, prices: Record<string, string>, lang = 'en') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((l) => {
    localStorage.setItem('dukaan.demoCleared', '1');
    localStorage.setItem('dukaan.lang', l);
  }, lang);
  await page.goto('/');
  await expect(page.locator('.start-card')).toBeVisible({ timeout: 30_000 });
  await page.locator('.start-card .business-type').first().click();
  for (const [name, value] of Object.entries(prices)) await page.locator('.ready-row', { hasText: name }).locator('input').fill(value);
  await page.locator('.ready-save button').click();
  await expect(page.locator('.product-card:not(.add-tile)')).toHaveCount(Object.keys(prices).length);
  return errors;
}

async function sell(page: Page, name: string, chip: string) {
  await tab(page, 'Sell');
  await product(page, name).click();
  await page.locator('.kg-chips button', { hasText: chip }).first().click();
  await page.locator('.sheet .primary-button').click();
  await page.locator('.cart-bar').click();
  await page.locator('.sheet .primary-button').click();
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: /^Confirm/ }).click();
  await expect(page.locator('.sheet')).toHaveCount(0);
}

const buyRow = (page: Page, name: string) => page.locator('.buy-row', { hasText: name });
const total = (page: Page) => page.locator('.profit-math .total strong');

async function deliver(page: Page, name: string, qty: string, cost: string) {
  await tab(page, 'Meat');
  await buyRow(page, name).getByRole('button', { name: 'Restock' }).click();
  await expect(page.locator('.pick3')).toHaveCount(0); // weighed, not in sacks
  await page.locator('.stepper input').fill(qty);
  await page.locator('.count-row input').last().fill(cost);
  await page.getByRole('button', { name: /^Add .* to stock/ }).click();
  await expect(page.locator('.sheet')).toHaveCount(0);
}

test('chicken, fish and milk have stock, goat has a switch', async ({ page }) => {
  const errors = await meatShop(page, { 'Goat with bone': '20000', 'Chicken breast': '15000', Fish: '12000', 'Camel milk': '6000' });
  // Nothing came in yet, and goat says nothing about it.
  await expect(product(page, 'Chicken breast')).toContainText('None left');
  await expect(product(page, 'Goat with bone')).not.toContainText(/left|stock/);
  await expect(page.locator('.today .warn')).toHaveText('Running low3 items');

  await deliver(page, 'Chicken breast', '20', '9000');
  await deliver(page, 'Fish', '12.5', '8000');
  await expect(buyRow(page, 'Camel milk')).toBeVisible();
  await expect(page.locator('.counted', { hasText: 'Chicken breast' })).toContainText('20');
  await expect(page.getByRole('switch', { name: 'Goat with bone' })).toBeVisible();
  await expect(page.getByRole('switch')).toHaveCount(1);
  await expect(page.locator('.sell-header')).toContainText('UGX 450,000'); // 20 × 15,000 + 12.5 × 12,000
  await page.screenshot({ path: 'test-results/both-1-meat.png' });

  // Selling takes it off; the scale sheet knows how much there is.
  await tab(page, 'Sell');
  await product(page, 'Chicken breast').click();
  await expect(page.locator('.sheet')).toContainText('20 kg in stock');
  await expect(page.locator('.sheet')).not.toContainText('mark finished');
  await page.locator('.sheet input[type=number]').first().fill('25');
  await expect(page.locator('.sheet')).toContainText('more than the 20 kg in stock');
  await page.screenshot({ path: 'test-results/both-2-weigh.png' });
  await page.locator('.sheet .link-button').click();
  await sell(page, 'Chicken breast', '10 kg');
  await expect(product(page, 'Chicken breast')).toContainText('10 kg in stock');
  await page.screenshot({ path: 'test-results/both-3-sell.png' });

  // Weighed what is left, and the form with stock and buying price.
  await tab(page, 'Meat');
  await page.locator('.counted', { hasText: 'Chicken breast' }).click();
  await page.screenshot({ path: 'test-results/both-4-restock.png' });
  await page.getByPlaceholder('Weight in kg').fill('1.5');
  await page.getByRole('button', { name: 'Set weight' }).click();
  await expect(buyRow(page, 'Chicken breast')).toContainText('Only 1.5 kg left');
  await buyRow(page, 'Chicken breast').getByRole('button', { name: 'Restock' }).click();
  await page.getByRole('button', { name: /Edit/ }).click();
  await expect(page.locator('.form')).toContainText('Buying price');
  await expect(page.locator('.form')).toContainText('Warn at or below');
  await page.locator('.sheet .link-button').first().click();
  await page.locator('.ready-row', { hasText: 'Chicken wings' }).click();
  await expect(page.locator('.form')).toContainText('Starting stock');
  await page.locator('.sheet .link-button').first().click();

  // A cancelled sale goes back in stock.
  await tab(page, 'Report');
  await page.locator('.sale-open').first().click();
  await page.getByRole('button', { name: /Cancel or return/ }).click();
  await expect(page.locator('.sheet')).toContainText('Goes back in stock');
  await page.locator('.danger-fill').click();
  await expect(page.locator('.sheet')).toContainText('11.5 kg');
  expect(errors).toEqual([]);
});

test('one profit from both ways, and nothing taken off twice', async ({ page }) => {
  const errors = await meatShop(page, { 'Goat with bone': '20000', 'Chicken breast': '15000', 'Camel milk': '6000' });
  await deliver(page, 'Chicken breast', '20', '9000');
  await sell(page, 'Chicken breast', '10 kg'); // 150,000, cost 90,000
  await sell(page, 'Goat with bone', '10 kg'); // 200,000

  // Before a goat is written: only the chicken's profit is known.
  await tab(page, 'Report');
  await expect(page.locator('.meat-profit .big')).toHaveText('UGX 60,000');
  await expect(page.locator('.meat-profit')).toContainText('tap Add a cost');

  await page.getByRole('button', { name: /Add a cost/ }).click();
  await page.locator('.cost-chips .chip', { hasText: 'Goat' }).click();
  await page.locator('.cost-sheet .big-input').fill('130000');
  await page.locator('.cost-sheet').getByRole('button', { name: /MTN/ }).click();
  await page.locator('.cost-sheet .primary-button').click();
  await expect(page.locator('.cost-sheet')).toHaveCount(0);
  // 60,000 + 200,000 − 130,000
  await expect(page.locator('.meat-profit .big')).toHaveText('UGX 130,000');
  await expect(page.locator('.meat-profit .math-line')).toContainText('60,000');
  await page.screenshot({ path: 'test-results/both-5-today.png', fullPage: true });
  await page.locator('.hero-seg button', { hasText: '7 days' }).click();
  await expect(total(page)).toHaveText('UGX 130,000');
  await expect(page.locator('.profit-math .math-line', { hasText: 'other meat' })).toContainText('200,000');
  await page.screenshot({ path: 'test-results/both-6-week.png', fullPage: true });

  // Milk sold without a buying price is said, not counted as all profit.
  await sell(page, 'Camel milk', '1 L');
  await tab(page, 'Report');
  await expect(page.locator('.meat-profit .big')).toHaveText('UGX 130,000');
  await expect(page.locator('.meat-profit')).toContainText('no buying price');
  await page.locator('.summary-open').click();
  await expect(page.locator('.summary-total')).toContainText('UGX 130,000');
  await expect(page.locator('.sheet').last()).toContainText('no buying price');
  expect(errors).toEqual([]);
});

test('a shop with only chicken has a profit for one day', async ({ page }) => {
  await meatShop(page, { 'Chicken breast': '15000' });
  await deliver(page, 'Chicken breast', '20', '9000');
  await sell(page, 'Chicken breast', '10 kg');
  await tab(page, 'Report');
  await expect(page.locator('.meat-profit .card-title')).toHaveText('Profit');
  await expect(page.locator('.meat-profit .big')).toHaveText('UGX 60,000');
  await expect(page.locator('.meat-profit')).not.toContainText('animal');
  await page.getByRole('button', { name: /Add a cost/ }).click();
  await page.locator('.cost-chips .chip', { hasText: 'Transport' }).click();
  await page.locator('.cost-sheet .big-input').fill('5000');
  await page.locator('.cost-sheet .primary-button').click();
  await expect(page.locator('.meat-profit .big')).toHaveText('UGX 55,000');
});

test('both ways, in Somali', async ({ page }) => {
  await meatShop(page, { 'Hilib adhi laf leh': '20000', Kalluun: '12000', 'Caano geel': '6000' }, 'so');
  await page.locator('nav button').nth(2).click();
  await page.locator('.buy-row', { hasText: 'Kalluun' }).getByRole('button').click();
  await page.locator('.stepper input').fill('12.5');
  await page.locator('.count-row input').last().fill('8000');
  await page.locator('.sheet .primary-button').click();
  await expect(page.locator('.counted', { hasText: 'Kalluun' })).toContainText('12.5');
  await page.screenshot({ path: 'test-results/both-so-meat.png' });
  await page.locator('.counted').click();
  await page.screenshot({ path: 'test-results/both-so-restock.png' });
  await page.locator('.sheet .link-button').click();
  await page.locator('nav button').nth(0).click();
  await product(page, 'Kalluun').click();
  await page.locator('.kg-chips button', { hasText: '10 kg' }).click();
  await page.locator('.sheet .primary-button').click();
  await page.locator('.cart-bar').click();
  await page.locator('.sheet .primary-button').click();
  await page.getByRole('button', { name: 'Sax ah', exact: true }).click();
  await page.locator('.sheet .primary-button').click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  await page.locator('nav button').nth(3).click();
  await expect(page.locator('.meat-profit .big')).toHaveText('UGX 40,000');
  await page.screenshot({ path: 'test-results/both-so-report.png', fullPage: true });
});
