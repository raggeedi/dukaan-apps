import { expect, test } from '@playwright/test';
import { openApp, product, tab } from './helpers';

test('a product’s name is made by tapping: what, company, size', async ({ page }) => {
  const errors = await openApp(page);
  await tab(page, 'Stock');
  await page.locator('.add-product-bar').click();
  await page.screenshot({ path: 'test-results/names-1-form.png' });
  await page.locator('.name-row button', { hasText: 'Water' }).click();
  await expect(page.getByRole('heading', { name: 'Which company?' })).toBeVisible();
  await page.screenshot({ path: 'test-results/names-2-company.png' });
  await page.getByRole('button', { name: 'Dasani' }).click();
  await page.screenshot({ path: 'test-results/names-3-size.png' });
  await page.getByRole('button', { name: '500ml', exact: true }).click();

  await expect(page.getByLabel('Name *')).toHaveValue('Dasani water 500ml');
  await expect(page.locator('.pic-row img')).toHaveAttribute('src', /water/);
  await expect(page.locator('.select-like')).toContainText('Drinks');
  await expect(page.getByLabel('Selling price')).toBeFocused();
  await page.getByLabel('Selling price').fill('1000');
  await page.screenshot({ path: 'test-results/names-4-done.png' });
  await page.getByRole('button', { name: 'Save product' }).click();
  await tab(page, 'Sell');
  await expect(product(page, 'Dasani water 500ml')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a company and size typed once are there to tap next time', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Stock');
  await page.locator('.add-product-bar').click();
  await page.locator('.name-row button', { hasText: 'Water' }).click();
  await page.getByPlaceholder('Another company').fill('Zamzam');
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.getByPlaceholder('Another size').fill('700 ML');
  await page.getByPlaceholder('Another size').press('Enter');
  await expect(page.getByLabel('Name *')).toHaveValue('Zamzam water 700ml');
  await page.getByLabel('Selling price').fill('1000');
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  await expect(page.getByText('Zamzam water 700ml')).toBeVisible();

  await page.locator('.add-product-bar').click();
  await page.locator('.name-row button', { hasText: 'Water' }).click();
  await expect(page.locator('.tap-grid button').first()).toHaveText('Zamzam');
  await page.locator('.tap-grid button').first().click();
  await expect(page.locator('.tap-grid button').first()).toHaveText('700ml');
  // Back, and tapping outside, never lose the form.
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: 'Which company?' })).toBeVisible();
  await page.locator('.sheet-backdrop.top').click({ position: { x: 10, y: 10 } });
  await expect(page.getByRole('heading', { name: 'New product' })).toBeVisible();
});

test('things with no company skip that step, loose things are sold by the kg', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Stock');
  await page.locator('.add-product-bar').click();
  await page.getByRole('button', { name: 'All things' }).click();
  await page.screenshot({ path: 'test-results/names-5-all.png' });
  await page.getByPlaceholder('Search, e.g. sugar').fill('onion');
  await page.locator('.name-sheet .food-photo-grid button').first().click();
  await page.getByRole('button', { name: 'Loose, by the kg' }).click();
  await expect(page.getByLabel('Name *')).toHaveValue('Onions');
  await expect(page.locator('.unit-grid .active')).toHaveText('Kg');
  await expect(page.locator('.select-like')).toContainText('Fruit & vegetables');

  // One tap for a thing with nothing to choose, and typing for one not in the list.
  await page.getByRole('button', { name: 'All things' }).click();
  await page.getByPlaceholder('Search, e.g. sugar').fill('hammer');
  await page.locator('.name-sheet .food-photo-grid button').first().click();
  await expect(page.getByLabel('Name *')).toHaveValue('Hammer');
  await page.getByRole('button', { name: 'All things' }).click();
  await page.getByPlaceholder('Search, e.g. sugar').fill('Henna cone');
  await page.getByRole('button', { name: /Henna cone/ }).click();
  await expect(page.getByLabel('Name *')).toHaveValue('Henna cone');
});

test('in Somali the name is written in Somali', async ({ page }) => {
  await openApp(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: 'Soomaali' }).first().click();
  await page.locator('nav button').nth(2).click();
  await page.locator('.add-product-bar').click();
  await page.screenshot({ path: 'test-results/names-so-1-form.png' });
  await page.locator('.name-row button', { hasText: 'Biyo' }).click();
  await page.screenshot({ path: 'test-results/names-so-2-company.png' });
  await page.getByRole('button', { name: 'Dasani' }).click();
  await page.screenshot({ path: 'test-results/names-so-3-size.png' });
  await page.getByRole('button', { name: '500ml', exact: true }).click();
  await expect(page.getByLabel('Magac *')).toHaveValue('Biyo Dasani 500ml');
  await page.screenshot({ path: 'test-results/names-so-4-done.png' });
});
