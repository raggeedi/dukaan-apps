import { expect, test, type Page } from '@playwright/test';
import { openApp, tab } from './helpers';

// The Report said "UGX 14k" for a sale of 13,500, beside 10k in cash and 3,500
// on credit: the boxes did not add up. Amounts show in full, and still fit.
async function sell(page: Page, price: string) {
  await tab(page, 'Stock');
  await page.getByRole('button', { name: '+ New product' }).click();
  await page.locator('.sheet input[placeholder^="e.g."]').first().fill(`Thing ${price}`);
  await page.getByLabel(/Selling price/).fill(price);
  await page.locator('.sheet button[type="submit"]').click();
  await tab(page, 'Sell');
  await page.locator('.product-card', { hasText: `Thing ${price}` }).click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: /^Confirm/ }).click();
  await tab(page, 'Report');
}

const amounts = (page: Page) => page.locator('.kpi .fit-money');

async function allFit(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  const tooWide = await page.locator('.fit-money, .method-row').evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
  expect(tooWide).toEqual([]);
}

test('the Report and the Sell screen show full amounts that fit a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const errors = await openApp(page);
  await tab(page, 'Report');
  const number = async () => Number((await amounts(page).first().innerText()).replace(/\D/g, ''));
  // The demo's own sales of today, once they are loaded.
  await expect(amounts(page).first()).not.toHaveText('UGX 0');
  const before = await number();
  await sell(page, '13500');
  const full = (n: number) => `UGX ${n.toLocaleString('en-US')}`;
  await expect(amounts(page).first()).toHaveText(full(before + 13500));
  await allFit(page);
  await page.screenshot({ path: 'test-results/amounts-small.png', fullPage: true });

  await sell(page, '45250500');
  await expect(amounts(page).first()).toHaveText(full(before + 13500 + 45250500));
  await allFit(page);
  await page.screenshot({ path: 'test-results/amounts-big.png', fullPage: true });
  await tab(page, 'Sell');
  await expect(page.locator('.today .fit-money').first()).toHaveText(full(before + 13500 + 45250500));
  await allFit(page);
  await page.screenshot({ path: 'test-results/amounts-sell.png' });
  expect(errors).toEqual([]);
});
