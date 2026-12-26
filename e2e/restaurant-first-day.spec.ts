import { expect, test, type Page } from '@playwright/test';
import { openApp, product, tab } from './helpers';

// What a new restaurant owner runs into on the first day.

async function makeRestaurant(page: Page) {
  await tab(page, 'More');
  await page.getByRole('button', { name: /Shop name and type/ }).click();
  await page.getByLabel('Business type').selectOption('restaurant');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('nav')).toContainText('Menu');
  await tab(page, 'Sell');
}

async function saveOrder(page: Page, table: string) {
  await product(page, 'Chapati').click();
  await page.getByRole('button', { name: 'Save, pay later' }).click();
  await page.locator('.table-grid').getByRole('button', { name: table, exact: true }).click();
  await page.getByRole('button', { name: `Save · Table ${table}` }).click();
}

test('an order just saved is seen at once: from far down the menu, and as the fifth one', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openApp(page);
  await makeRestaurant(page);
  for (const table of ['1', '2', '3', '4', '5']) {
    await page.evaluate(() => window.scrollTo(0, 600));
    await saveOrder(page, table);
    await expect(page.locator('.wait-strip')).toBeInViewport();
  }
  const last = page.locator('.wait-chip', { hasText: 'Table 5' });
  await last.scrollIntoViewIfNeeded();
  await last.click();
  await expect(page.locator('h1')).toContainText('Table 5');
});

test('a food picture gives a new dish its name, and a second dish with that name is asked about', async ({ page }) => {
  await openApp(page);
  await makeRestaurant(page);
  await tab(page, 'Menu');
  const form = page.locator('.sheet');
  await page.getByRole('button', { name: /New dish/ }).click();
  await expect(form.getByRole('button', { name: 'Write the name' })).toBeDisabled();
  await form.getByRole('button', { name: 'Macaroni' }).click();
  await expect(form.getByLabel('Name *')).toHaveValue('Macaroni');
  // Another picture instead: its name too. A typed name stays.
  await form.getByRole('button', { name: 'Salad' }).click();
  await expect(form.getByLabel('Name *')).toHaveValue('Salad');
  await form.getByLabel('Name *').fill('Rice');
  await form.getByRole('button', { name: 'Macaroni' }).click();
  await expect(form.getByLabel('Name *')).toHaveValue('Rice');

  await expect(form.getByRole('button', { name: 'Write the price' })).toBeDisabled();
  await form.getByLabel(/Price of a full plate/).fill('5000');
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form.getByText('Rice is on the Menu already.', { exact: false })).toBeVisible();
  await form.getByLabel('Name *').fill('Rice with beans');
  await form.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(page.locator('.menu-row', { hasText: 'Rice with beans' })).toBeVisible();
});

test('a restaurant with no dishes: Sell leads to the Menu', async ({ page }) => {
  await openApp(page);
  await makeRestaurant(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: /Demo data/ }).click();
  await page.getByRole('button', { name: 'Clear demo data' }).click();
  await page.getByRole('checkbox', { name: /Also delete the demo products/ }).check();
  await page.getByRole('button', { name: 'Yes, delete it' }).click();
  await tab(page, 'Menu');
  // The sample dishes stay with a restaurant: take them off one by one.
  while (await page.locator('.menu-row-main').count()) {
    const left = await page.locator('.menu-row-main').count();
    await page.locator('.menu-row-main').first().click();
    await page.getByRole('button', { name: /Delete dish/ }).click();
    await page.getByRole('button', { name: /Yes, delete/ }).click();
    await expect(page.locator('.menu-row-main')).toHaveCount(left - 1);
  }
  await tab(page, 'Sell');
  await page.getByRole('button', { name: 'Open the Menu' }).click();
  await expect(page.getByRole('button', { name: /New dish/ })).toBeVisible();
});

test('a loss is red on the Report', async ({ page }) => {
  await openApp(page);
  await makeRestaurant(page);
  await tab(page, 'Report');
  await page.getByRole('button', { name: /Add a cost/ }).click();
  await page.locator('.sheet').getByRole('button', { name: /Market/ }).click();
  await page.locator('.sheet').getByLabel('How much?').fill('90000000');
  await page.locator('.sheet .primary-button').click();
  const profit = page.locator('.kpi.profit');
  await expect(profit).toContainText('You lost money');
  const colours = await profit.evaluate((box) => ['strong', 'em'].map((tag) => getComputedStyle(box.querySelector(tag)!).color));
  expect(colours[0]).toBe(colours[1]);
});

test('more cash paid out for costs than came in: the day summary says where it came from', async ({ page }) => {
  await openApp(page);
  await makeRestaurant(page);
  await tab(page, 'Report');
  await page.getByRole('button', { name: /Add a cost/ }).first().click();
  const sheet = page.locator('.sheet');
  await sheet.getByRole('button', { name: /Monthly/ }).click();
  await sheet.getByRole('button', { name: /Rent/ }).click();
  await sheet.locator('.big-input').fill('9000000');
  await sheet.locator('.primary-button').last().click();
  await expect(sheet).toHaveCount(0);
  await page.getByRole('button', { name: /Today's summary/ }).click();
  await expect(sheet.getByText('The rest was from money you had before.', { exact: false })).toBeVisible();
});

test('an order that is too much for one sale can’t be saved to pay later', async ({ page }) => {
  await openApp(page);
  await makeRestaurant(page);
  await tab(page, 'Menu');
  const sheet = page.locator('.sheet');
  await page.getByRole('button', { name: /New dish/ }).click();
  await sheet.getByLabel('Name *').fill('Whole camel');
  await sheet.getByLabel(/Price of a full plate/).fill('999999999');
  await sheet.getByRole('button', { name: 'Save', exact: true }).click();
  await tab(page, 'Sell');
  await product(page, 'Whole camel').click();
  await sheet.locator('.kg-chips button', { hasText: '4 plates' }).click();
  await sheet.locator('.primary-button').click();
  await page.getByRole('button', { name: 'Save, pay later' }).click();
  await sheet.locator('.table-grid').getByRole('button', { name: '4', exact: true }).click();
  await expect(sheet.getByText('This is too much for one sale.', { exact: false })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Save · Table 4' })).toBeDisabled();
});

test('a phone set to large display: every tab and the Report’s periods fit, in Somali', async ({ page }) => {
  await page.setViewportSize({ width: 280, height: 500 });
  await openApp(page);
  await makeRestaurant(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: 'Soomaali' }).click();
  const fits = (selector: string) =>
    page.locator(selector).evaluateAll((all) => all.every((e) => e.getBoundingClientRect().right <= innerWidth && e.scrollWidth <= e.clientWidth + 1));
  await expect(page.locator('nav button')).toHaveCount(5);
  expect(await fits('nav button')).toBe(true);
  await page.locator('nav').getByRole('button', { name: 'Warbixin' }).click();
  await expect(page.locator('.hero-seg.four button')).toHaveCount(4);
  expect(await fits('.hero-seg.four button')).toBe(true);
});
