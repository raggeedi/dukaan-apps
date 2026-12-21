import { expect, test, type Page } from '@playwright/test';
import { openApp, product, tab } from './helpers';

// Receipts are optional: off until the owner switches them on in More.

// Remember what the app asked the browser to open or print, instead of doing it.
async function catchPrintAndLinks(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { printed: number; opened: string[] };
    w.printed = 0;
    w.opened = [];
    window.print = () => void w.printed++;
    window.open = ((url: string) => {
      w.opened.push(url);
      return null;
    }) as typeof window.open;
  });
}

async function switchOnReceipts(page: Page, printer: boolean) {
  await tab(page, 'More');
  await page.getByRole('button', { name: /Receipts/ }).click();
  await page.getByRole('switch', { name: 'Give receipts' }).click();
  if (printer) await page.getByRole('switch', { name: 'We have a printer' }).click();
  await page.getByLabel('Phone number on receipt').fill('0759 220311');
  await page.getByLabel('Words at the bottom').fill('Thank you!');
  await page.getByLabel('Words at the bottom').blur();
  await tab(page, 'Sell');
}

async function checkout(page: Page) {
  await product(page, 'Bread').click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: '10,000', exact: true }).click();
}

test('receipts are off at the start: Checkout looks as before', async ({ page }) => {
  await openApp(page);
  await checkout(page);
  await expect(page.getByText('Receipt?')).toHaveCount(0);
});

test('a shop with a printer prints the receipt when the sale is confirmed', async ({ page }) => {
  await catchPrintAndLinks(page);
  const errors = await openApp(page);
  await switchOnReceipts(page, true);
  await checkout(page);
  const choice = page.locator('.receipt-choice');
  await expect(choice.getByRole('button')).toHaveText(['No receipt', '🖨️ Print', '💬 WhatsApp']);
  await choice.getByRole('button', { name: /Print/ }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();

  // The print page opens with only the receipt on it.
  const paper = page.locator('.receipt-portal .receipt-paper');
  await expect(paper).toContainText('Bread');
  await expect(paper).toContainText('0759 220311');
  await expect(paper).toContainText('Thank you!');
  await expect(paper).toContainText('UGX 4,500'); // the change
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(paper).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a shop without a printer only offers WhatsApp', async ({ page }) => {
  await catchPrintAndLinks(page);
  await openApp(page);
  await switchOnReceipts(page, false);
  await checkout(page);
  const choice = page.locator('.receipt-choice');
  await expect(choice.getByRole('button')).toHaveText(['No receipt', '💬 WhatsApp']);
  await choice.getByRole('button', { name: /WhatsApp/ }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();

  await expect(page.getByText('Send receipt on WhatsApp')).toBeVisible();
  await page.getByPlaceholder('063 418 5520').fill('0772 123456');
  await page.getByRole('button', { name: /Open WhatsApp/ }).click();
  const opened = await page.evaluate(() => (window as unknown as { opened: string[] }).opened);
  expect(opened).toHaveLength(1);
  expect(opened[0]).toMatch(/^https:\/\/wa\.me\/256772123456\?text=/);
  expect(decodeURIComponent(opened[0])).toContain('1× Bread');
});

test('an old sale can be sent again from the Report', async ({ page }) => {
  await catchPrintAndLinks(page);
  await openApp(page);
  await switchOnReceipts(page, true);
  await tab(page, 'Report');
  await page.getByRole('button', { name: 'Receipt' }).first().click();
  await expect(page.locator('.receipt-sheet .receipt-paper')).toBeVisible();
  await page.locator('.receipt-sheet').getByRole('button', { name: /Print/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
});

test('a barcode scanner on a computer puts the product in the cart', async ({ page }) => {
  await openApp(page);
  // A scanner "types" the code very fast and presses Enter, wherever the cursor is.
  const scan = async () => {
    await page.locator('.product-card').first().focus().catch(() => {});
    await page.locator('h1').first().click();
    await page.keyboard.type('6001234567890', { delay: 5 });
    await page.keyboard.press('Enter');
  };
  await scan();
  await expect(page.getByText('No product has barcode 6001234567890')).toBeVisible();

  // Add it as a new product: the scanned code is filled in.
  await page.getByText('New product').first().click();
  await page.getByLabel(/Name/).fill('Milk');
  await page.locator('.form-row input[type="number"]').first().fill('2000');
  await expect(page.locator('.sheet input[value="6001234567890"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Save product' }).click();

  await page.locator('input.search').fill('');
  await scan();
  await expect(page.locator('.cart-bar')).toContainText('1 item');
  await expect(page.locator('.cart-bar')).toContainText('2,000');
});
