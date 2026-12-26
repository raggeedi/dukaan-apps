import { expect, test, type Page } from '@playwright/test';
import { openApp, product, tab } from './helpers';

// A new meat shop with a few prices, and no demo.
async function meatShop(page: Page, lang = 'en') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((l) => {
    localStorage.setItem('dukaan.demoCleared', '1');
    localStorage.setItem('dukaan.lang', l);
  }, lang);
  await page.goto('/');
  await expect(page.locator('.start-card')).toBeVisible({ timeout: 30_000 });
  await page.locator('.start-card .business-type').first().click();
  const price = async (name: string, value: string) => page.locator('.ready-row', { hasText: name }).locator('input').fill(value);
  const names = lang === 'so' ? ['Hilib adhi laf leh', "Hilib adhi laf la'", 'Beer adhi', "Hilib lo' shiidan"] : ['Goat with bone', 'Goat without bone', 'Goat liver', 'Beef mince'];
  for (const [i, value] of ['20000', '24000', '18000', '17000'].entries()) await price(names[i], value);
  await page.locator('.ready-save button').click();
  await expect(page.locator('.product-card:not(.add-tile)')).toHaveCount(4);
  return errors;
}

const NO_STOCK = /in stock|None left|Only .* left|Running low|Buy soon|more than the/i;
const kpi = (page: Page, name: string) => page.locator('.kpi', { hasText: name });

async function pay(page: Page) {
  await page.locator('.cart-bar').click();
  await page.locator('.sheet .primary-button').click();
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: /^Confirm/ }).click();
  await expect(page.locator('.sheet')).toHaveCount(0);
}

async function addGoat(page: Page, amount: string) {
  await page.getByRole('button', { name: /Add a cost/ }).click();
  await page.locator('.cost-chips .chip', { hasText: 'Goat' }).click();
  await page.locator('.cost-sheet .big-input').fill(amount);
  await page.locator('.cost-sheet').getByRole('button', { name: /MTN/ }).click();
  await page.locator('.cost-sheet .primary-button').click();
  await expect(page.locator('.cost-sheet')).toHaveCount(0);
}

test('no stock numbers: sell, mark finished, bring back', async ({ page }) => {
  const errors = await meatShop(page);
  await expect(page.locator('.screen')).not.toContainText(NO_STOCK);
  await expect(page.locator('.today .warn')).toHaveText('Finished0');

  // The last of it: in the cart, and finished.
  await product(page, 'Goat without bone').click();
  await expect(page.locator('.sheet')).not.toContainText(NO_STOCK);
  await expect(page.getByRole('button', { name: 'Nothing left: mark finished' })).toBeVisible();
  await page.locator('.kg-chips button', { hasText: '2 kg' }).click();
  await expect(page.locator('.sheet')).not.toContainText(NO_STOCK);
  await page.screenshot({ path: 'test-results/nostock-1-weigh.png' });
  await page.getByRole('button', { name: 'This 2 kg is the last: mark finished' }).click();
  await expect(product(page, 'Goat without bone')).toContainText('Finished');
  await expect(page.locator('.today .warn')).toHaveText('Finished1');
  await page.locator('.cart-bar').click();
  await expect(page.locator('.sheet')).toContainText('48,000');
  await expect(page.locator('.sheet')).not.toContainText(NO_STOCK);
  await page.locator('.sheet .link-button').click();
  await pay(page);

  // Finished with nothing picked. It stays finished, also after a restart.
  await product(page, 'Goat liver').click();
  await page.getByRole('button', { name: 'Nothing left: mark finished' }).click();
  await expect(product(page, 'Goat liver')).toContainText('Finished');
  await expect(page.locator('.cart-bar')).toHaveCount(0);
  await page.reload();
  await expect(product(page, 'Goat liver')).toContainText('Finished', { timeout: 30_000 });
  await page.screenshot({ path: 'test-results/nostock-2-sell.png' });

  // Tapped while finished: nothing is sold before it is brought back.
  await product(page, 'Goat liver').click();
  await expect(page.locator('.sheet')).toContainText('can’t be sold now');
  await page.screenshot({ path: 'test-results/nostock-3-back.png' });
  await page.getByRole('button', { name: 'It is back, sell it' }).click();
  await expect(page.locator('.kg-chips')).toBeVisible();
  await page.locator('.sheet .link-button').click();
  await expect(product(page, 'Goat liver')).not.toContainText('Finished');

  // The Meat tab: a switch each, and one for the whole goat.
  await tab(page, 'Meat');
  await expect(page.locator('.screen')).not.toContainText(NO_STOCK);
  const goat = page.getByRole('switch', { name: 'All: Goat' });
  await expect(page.getByRole('switch', { name: 'Goat without bone' })).toHaveAttribute('aria-checked', 'false');
  await page.screenshot({ path: 'test-results/nostock-4-meat.png' });
  await goat.click();
  await expect(page.locator('.meat-group .menu-row.off')).toHaveCount(3);
  await expect(page.getByRole('switch', { name: 'Beef mince' })).toHaveAttribute('aria-checked', 'true');
  await goat.click();
  await expect(page.locator('.meat-group .menu-row.off')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the profit is the sales less the animals bought', async ({ page }) => {
  const errors = await meatShop(page);
  await tab(page, 'Report');
  await expect(page.locator('.meat-profit')).toContainText('tap Add a cost');
  await tab(page, 'Sell');
  await product(page, 'Goat with bone').click();
  await page.locator('.kg-chips button', { hasText: '10 kg' }).click();
  await page.locator('.sheet .primary-button').click();
  await pay(page);

  await tab(page, 'Report');
  // What a meat shop buys, not a restaurant's market and charcoal.
  await page.getByRole('button', { name: /Add a cost/ }).click();
  await expect(page.locator('.cost-chips .chip').first()).toContainText('Goat');
  // (Chicken, fish and milk have a buying price instead.)
  await expect(page.locator('.cost-chips')).not.toContainText(/Market|charcoal|Chicken|Fish|Milk/);
  await page.screenshot({ path: 'test-results/nostock-5-cost.png' });
  await page.locator('.cost-sheet').getByRole('button', { name: 'Cancel' }).click();
  await addGoat(page, '150000');
  await expect(kpi(page, 'Costs')).toContainText('150,000');
  await expect(page.locator('.meat-profit')).toContainText('7 days');
  await expect(page.locator('.meat-profit .big')).toHaveText('UGX 50,000');
  await expect(page.locator('.card', { hasText: 'What was sold' })).toContainText('10 kg');
  await expect(page.locator('.card', { hasText: 'What was sold' })).toContainText('UGX 200,000');
  await page.screenshot({ path: 'test-results/nostock-6-today.png', fullPage: true });

  await page.locator('.summary-open').click();
  await expect(page.locator('.summary-total')).toContainText('UGX 50,000');
  await expect(page.locator('.summary-total')).toContainText('7 days');
  await page.locator('.summary-portal .link-button').click();

  await page.locator('.hero-seg button', { hasText: '7 days' }).click();
  const math = page.locator('.profit-math');
  await expect(math.locator('.math-line', { hasText: 'Goat' })).toContainText('− 150,000');
  await expect(math.locator('.total')).toContainText('UGX 50,000');
  await page.screenshot({ path: 'test-results/nostock-7-week.png', fullPage: true });

  // Cancelled: nothing about stock, and the sale is out of the profit.
  await page.locator('.sale-open').first().click();
  await page.getByRole('button', { name: /Cancel or return/ }).click();
  await expect(page.locator('.sheet')).not.toContainText(/stock/i);
  await page.locator('.danger-fill').click();
  await expect(page.locator('.done-title')).toHaveText('Sale cancelled');
  await expect(page.locator('.sheet')).not.toContainText(/stock/i);
  await page.locator('.sheet .link-button').first().click();
  await expect(math.locator('.total')).toContainText('-UGX 150,000');
  expect(errors).toEqual([]);
});

test('a shop with buying prices keeps the profit of its old days', async ({ page }) => {
  const errors = await openApp(page); // the demo shop: 30 days of sales, with buying prices
  const num = async (text: Promise<string>) => Number((await text).replace(/[^\d-]/g, ''));
  await tab(page, 'Report');
  await expect.poll(() => num(kpi(page, 'Profit').locator('strong').innerText())).not.toBe(0);
  const today = await num(kpi(page, 'Profit').locator('strong').innerText());
  const todaySales = await num(kpi(page, 'Sales').locator('strong').innerText());
  await page.locator('.hero-seg button', { hasText: '7 days' }).click();
  await expect.poll(() => num(kpi(page, 'Profit').locator('strong').innerText())).not.toBe(today);
  const week = await num(kpi(page, 'Profit').locator('strong').innerText());

  await tab(page, 'More');
  await page.locator('.shop-row', { hasText: 'My Shop' }).click();
  await page.locator('.settings-card select').selectOption('meat');
  await page.locator('.settings-card').getByRole('button', { name: 'Save' }).click();
  await tab(page, 'Report');
  await page.locator('.hero-seg button', { hasText: '7 days' }).click();
  const total = page.locator('.profit-math .total strong');
  await expect.poll(() => num(total.innerText())).toBe(week);

  // From the first animal on: sales less what was spent. The days before stay.
  await addGoat(page, '100000');
  await expect.poll(() => num(total.innerText())).toBe(week - today + todaySales - 100000);
  await expect(page.locator('.profit-math')).toContainText('Profit before');
  await page.screenshot({ path: 'test-results/nostock-8-old-shop.png', fullPage: true });
  expect(errors).toEqual([]);
});

test('a worker marks meat finished, but sees no costs, no profit and no prices to change', async ({ page }) => {
  await meatShop(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: /Staff/ }).click();
  await page.getByPlaceholder('Name', { exact: true }).fill('Test Hodan');
  await page.getByPlaceholder('PIN', { exact: true }).fill('4321');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: /Switch user/ }).click();
  await page.locator('.client-row', { hasText: 'Test Hodan' }).click();
  await page.locator('.pin-input').fill('4321');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await tab(page, 'Meat');
  await page.getByRole('switch', { name: 'Goat liver' }).click();
  await expect(page.locator('.meat-group .menu-row.off')).toHaveCount(1);
  await expect(page.locator('.menu-row-main').first()).toBeDisabled();
  await expect(page.locator('.add-product-bar')).toHaveCount(0);
  await expect(page.locator('.ready-list')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/nostock-9-worker.png' });
  await tab(page, 'Report');
  await expect(page.locator('.screen')).not.toContainText(/Profit|Costs|Add a cost/);
});

test('without stock, in Somali', async ({ page }) => {
  await meatShop(page, 'so');
  await page.locator('nav button').nth(2).click();
  await expect(page.locator('h1')).toHaveText('Hilib');
  await page.getByRole('switch', { name: 'Beer adhi' }).click();
  await expect(page.locator('.meat-group')).not.toHaveCount(0);
  await expect(page.locator('.menu-row.off')).toContainText('Dhammaatay');
  await page.screenshot({ path: 'test-results/nostock-so-meat.png' });
  await page.locator('nav button').nth(0).click();
  await product(page, "Hilib adhi laf la'").click();
  await page.locator('.kg-chips button', { hasText: '2 kg' }).click();
  await page.screenshot({ path: 'test-results/nostock-so-weigh.png' });
  await page.locator('.sheet .link-button').click();
  await page.locator('nav button').nth(3).click();
  await page.screenshot({ path: 'test-results/nostock-so-report.png', fullPage: true });
});
