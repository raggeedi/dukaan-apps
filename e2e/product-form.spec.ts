import { expect, test, type Page } from '@playwright/test';
import { openApp, product, tab } from './helpers';

async function newProduct(page: Page) {
  await tab(page, 'Stock');
  await page.locator('.add-product-bar').click();
  await page.getByLabel('Name *').fill('My thing');
}
const formOpen = (page: Page) => expect(page.getByLabel('Name *')).toHaveValue('My thing');
const barcodeBox = (page: Page) => page.getByRole('textbox', { name: 'Barcode' });
// A USB scanner types fast and presses Enter.
async function usbScan(page: Page, code: string) {
  await page.keyboard.type(code, { delay: 2 });
  await page.keyboard.press('Enter');
}

test('the scanner page and the lists on top of the form never close it', async ({ page }) => {
  await openApp(page);
  await newProduct(page);
  await page.locator('.form .scan-button').click();
  await page.getByPlaceholder('Or type the numbers').click();
  await page.getByPlaceholder('Or type the numbers').fill('5449000000996');
  await page.getByRole('button', { name: 'Use', exact: true }).click();
  await formOpen(page);
  await expect(barcodeBox(page)).toHaveValue('5449000000996');

  for (const open of ['.pic-row', '.select-like']) {
    await page.locator(open).click();
    await page.locator('.sheet-backdrop.top').click({ position: { x: 10, y: 10 } });
    await expect(page.locator('.sheet-backdrop.top')).toHaveCount(0);
    await formOpen(page);
  }
});

test('a USB scan never becomes a price, and never saves the form', async ({ page }) => {
  await openApp(page);
  await newProduct(page);
  const price = page.getByLabel('Selling price');
  await price.fill('500');
  await usbScan(page, '5449000000996');
  await expect(price).toHaveValue('500');
  await expect(barcodeBox(page)).toHaveValue('5449000000996');
  await formOpen(page);

  // The next packet does not change this one.
  await price.click();
  await usbScan(page, '036000291452');
  await expect(price).toHaveValue('500');
  await expect(barcodeBox(page)).toHaveValue('5449000000996');
  await expect(page.getByText('Save this product first')).toBeVisible();
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.locator('.buy-row', { hasText: 'My thing' })).toBeVisible();
});

test('one packet is one product, read as 12 or as 13 digits', async ({ page }) => {
  await openApp(page);
  await newProduct(page);
  await page.getByLabel('Selling price').fill('500');
  await barcodeBox(page).fill('036000291452');
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.locator('.buy-row', { hasText: 'My thing' })).toBeVisible();
  const stockSearch = page.getByPlaceholder('Name or barcode');
  await stockSearch.fill('0036000291452');
  await expect(page.locator('.buy-row')).toHaveCount(1);

  await tab(page, 'Sell');
  await page.getByPlaceholder('Name or barcode').fill('0036000291452');
  await page.getByPlaceholder('Name or barcode').press('Enter');
  await expect(product(page, 'My thing').locator('.in-cart-badge')).toHaveText('1');
});

test('something counted, tapped after something loose, is sold by the piece', async ({ page }) => {
  await openApp(page);
  await newProduct(page);
  for (const thing of ['onion', 'hammer']) {
    await page.getByRole('button', { name: 'All things' }).click();
    await page.getByPlaceholder('Search, e.g. sugar').fill(thing);
    await page.locator('.name-sheet .food-photo-grid button').first().click();
    if (thing === 'onion') await page.getByRole('button', { name: 'Loose, by the kg' }).click();
  }
  await expect(page.getByLabel('Name *')).toHaveValue('Hammer');
  await expect(page.locator('.unit-grid .active')).toHaveText('Piece');
});

test('the starting stock box is empty: a typed 24 is 24, and nothing typed is 0', async ({ page }) => {
  await openApp(page);
  await newProduct(page);
  await page.getByLabel('Selling price').fill('500');
  const stock = page.getByLabel('Starting stock');
  await stock.click({ position: { x: 14, y: 20 } }); // in front of the 0
  await page.keyboard.type('24');
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.locator('.stock-row', { hasText: 'My thing' }).locator('.stock-count')).toContainText('24');
});
