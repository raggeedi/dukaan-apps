import { expect, test } from '@playwright/test';
import { openApp, product, tab } from './helpers';

test('add a new product with a barcode, find it on Sell, and sell it', async ({ page }) => {
  const errors = await openApp(page);
  await tab(page, 'Stock');
  await page.locator('.add-product-bar').click();
  await page.getByLabel('Name').fill('Test Biscuits');
  await page.getByLabel('Selling price').fill('1200');
  await page.getByLabel('Buying price').fill('900');
  await page.getByRole('textbox', { name: /^Barcode/ }).fill('6009876543210');
  await page.getByLabel('Starting stock').fill('12');
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.locator('.stock-row', { hasText: 'Test Biscuits' })).toContainText('12');

  // On Sell, typing the barcode finds it.
  await tab(page, 'Sell');
  await page.getByPlaceholder('Name or barcode').fill('6009876543210');
  await expect(page.locator('.product-card').first()).toContainText('Test Biscuits');
  await product(page, 'Test Biscuits').click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await expect(page.getByText(/saved/)).toBeVisible();
  await page.getByPlaceholder('Name or barcode').fill('');
  await expect(product(page, 'Test Biscuits')).toContainText('11 in stock');
  expect(errors).toEqual([]);
});

test('products show the ready-made pictures, and one can be picked for a product', async ({ page }) => {
  const errors = await openApp(page);
  // Demo products only have an emoji. Sugar has the same emoji as Rice: the
  // name decides, so it never shows rice. Eggs have no picture yet.
  await expect(product(page, 'Bread').locator('img.product-photo')).toHaveAttribute('src', /bread/);
  await expect(product(page, 'Rice').locator('img.product-photo')).toHaveAttribute('src', /rice/);
  await expect(product(page, 'Sugar').locator('img.product-photo')).toHaveAttribute('src', /sugar/);
  await expect(product(page, 'Eggs').locator('img.product-photo')).toHaveCount(0);

  await tab(page, 'Stock');
  await page.locator('.add-product-bar').click();
  await page.getByLabel('Name').fill('Test Shampoo');
  await page.getByLabel('Selling price').fill('5000');
  await page.locator('.pic-row').click();
  await page.getByPlaceholder('Search the pictures').fill('shaam'); // Somali works too
  await expect(page.locator('.food-photo-grid button')).toHaveCount(1);
  await page.getByRole('button', { name: 'Shampoo', exact: true }).click();
  await expect(page.locator('.pic-row img')).toHaveAttribute('src', /^data:image\/jpeg/);
  await page.getByRole('button', { name: 'Save product' }).click();

  // Saved with the product, and every picture on the Sell screen opens.
  await tab(page, 'Sell');
  await expect(product(page, 'Test Shampoo').locator('img')).toHaveAttribute('src', /^data:image\/jpeg/);
  const broken = await page.locator('.product-card img').evaluateAll(async (all) => {
    await Promise.all(all.map((i) => (i as HTMLImageElement).decode().catch(() => {})));
    return all.filter((i) => (i as HTMLImageElement).naturalWidth < 160).length;
  });
  expect(broken).toBe(0);
  expect(errors).toEqual([]);
});

test('a delivery adds to stock', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Stock');
  await page.locator('.stock-row', { hasText: 'Soap bar' }).click();
  await expect(page.locator('.sheet')).toContainText('18');
  await page.getByRole('button', { name: 'One more' }).first().click();
  await page.getByRole('button', { name: 'One more' }).first().click();
  const add = page.getByRole('button', { name: /^Add \d+ to stock/ });
  const n = Number((await add.innerText()).match(/\d+/)![0]);
  expect(n).toBeGreaterThanOrEqual(2);
  await add.click();
  await expect(page.locator('.stock-row', { hasText: 'Soap bar' })).toContainText(`${18 + n}in stock`);
});

test('in Somali, products show and are found by their Somali name on Sell and Stock', async ({ page }) => {
  const errors = await openApp(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: 'Soomaali' }).first().click();
  await expect(page.locator('nav')).toContainText('Iib');

  // Sell: "Digir" (Beans) is found by the name the screen shows.
  await page.locator('nav button').nth(0).click();
  await page.getByPlaceholder('Magac ama baarkood').fill('digir');
  await expect(page.locator('.product-card:not(.add-tile)')).toHaveCount(1);
  await expect(page.locator('.product-card').first()).toContainText('Digir');

  // Stock shows the same name, and finds it the same way.
  await page.locator('nav button').nth(2).click();
  await expect(page.locator('.stock-row', { hasText: 'Digir' })).toBeVisible();
  await expect(page.locator('.stock-row', { hasText: 'Beans' })).toHaveCount(0);
  await page.getByPlaceholder('Magac ama baarkood').fill('digir');
  await expect(page.locator('.stock-row')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('a product changed from yards to pieces: the cart rounds it to whole pieces', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Stock');
  await page.locator('.add-product-bar').click();
  await page.getByLabel('Name').fill('Test Carpet');
  await page.locator('.unit-grid button', { hasText: 'Yard' }).click();
  await page.getByLabel(/Price for 1 yard/).fill('12000');
  await page.getByLabel(/Starting stock/).fill('40');
  await page.getByRole('button', { name: 'Save product' }).click();

  await tab(page, 'Sell');
  await product(page, 'Test Carpet').click();
  await page.getByLabel('or type the yards').fill('2.5');
  await page.getByRole('button', { name: /Add 2½ yards/ }).click();

  await tab(page, 'Stock');
  await page.locator('.stock-row', { hasText: 'Test Carpet' }).click();
  await page.getByRole('button', { name: /Edit/ }).click();
  await page.locator('.unit-grid button', { hasText: 'Piece' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();

  await tab(page, 'Sell');
  await expect(page.locator('.cart-bar')).toContainText('3 items');
  await expect(page.locator('.cart-bar')).toContainText('36,000');
});

test('searching the stock keeps the totals on top', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Stock');
  await expect(page.locator('.stock-row').first()).toBeVisible();
  const totals = () => page.locator('.sell-header .today, .sell-header p').allInnerTexts();
  const before = await totals();
  await page.locator('.search').fill('soap');
  await expect(page.locator('.stock-row')).toHaveCount(1);
  expect(await totals()).toEqual(before);
});

test('restocking: a typed delivery and a typed buying price are both kept', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Stock');
  const row = page.locator('.stock-row', { hasText: 'Soap bar' });
  await row.click();
  const sheet = page.locator('.sheet');
  const arrived = sheet.locator('.stepper input');
  const cost = sheet.locator('input[type=number]').last();
  // Saving the price first: the panel stays, with the delivery still in it.
  await arrived.fill('7');
  await cost.fill('990');
  await sheet.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(sheet.getByRole('button', { name: 'Saved ✓' })).toBeVisible();
  await expect(arrived).toHaveValue('7');
  // Adding the delivery saves a price that was typed but not saved.
  await cost.fill('1010');
  await sheet.getByRole('button', { name: 'Add 7 to stock' }).click();
  await expect(row).toContainText('25in stock');
  await row.click();
  await expect(cost).toHaveValue('1010');
});

test('restocking sacks: a typed sack price follows the kind of sack', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Stock');
  const row = page.locator('.stock-row', { hasText: 'Beans' });
  const before = await row.locator('.stock-count').innerText();
  await row.click();
  const cost = page.locator('.sheet input[type=number]').last();
  await cost.fill('200000'); // 1 kiish, 50 kg: 4,000 a kg
  await page.locator('.pick3 button').nth(1).click();
  await expect(cost).toHaveValue('100000');
  await page.locator('.pick3 button').nth(2).click();
  await expect(cost).toHaveValue('4000');
  await page.locator('.sheet .primary-button').click();
  await expect(row.locator('.stock-count')).not.toHaveText(before, { useInnerText: true });
  await row.click();
  await expect(cost).toHaveValue('200000');
});

test('the mouse wheel over a price box does not change the price', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Stock');
  await page.locator('.add-product-bar').click();
  const price = page.getByLabel('Selling price');
  await price.fill('500');
  await price.hover();
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, 40);
    await page.waitForTimeout(100);
  }
  await expect(price).toHaveValue('500');
});

test('a kilo product stays one when its words are tapped; changed to pieces, a count is the count', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Stock');
  const beans = page.locator('.stock-row', { hasText: 'Beans' }); // 24.5 kg
  await beans.click();
  await page.locator('.edit-pill').click();
  await page.locator('.field', { has: page.locator('.unit-grid') }).click({ position: { x: 5, y: 5 } });
  await expect(page.locator('.unit-grid button.active')).toHaveText('Kg');
  await page.locator('.unit-grid').getByRole('button', { name: 'Piece' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await beans.click();
  await page.getByPlaceholder('Real count').fill('8');
  await page.getByRole('button', { name: 'Set count' }).click();
  await expect(beans).toContainText(/8\s*in stock/);
  // 8, not 8.5 shown as 8: the panel says it exactly.
  await beans.click();
  await expect(page.locator('.sheet-note strong').first()).toHaveText('8');
});

test('today on the calendar is drawn like the other days', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Report');
  await page.getByRole('button', { name: /📅/ }).click();
  const [today, other] = [page.locator('.cal-grid .is-today'), page.locator('.cal-grid button:not(.is-today)').first()];
  expect(await today.evaluate((el) => getComputedStyle(el).display)).toBe(await other.evaluate((el) => getComputedStyle(el).display));
});
