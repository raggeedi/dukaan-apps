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
  // Not the middle of the row: "+1 more" can be there, and that only lists the items.
  await page.locator('.sale-row').first().getByRole('button', { name: 'Open sale' }).click();
  await page.locator('.sale-sheet').getByRole('button', { name: /Receipt/ }).click();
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
  // No product has it yet: the form opens by itself, with the scanned code filled in.
  await expect(page.getByText('New barcode 6001234567890')).toBeVisible();
  await page.getByLabel(/Name/).fill('Milk');
  // The picture comes from the name.
  await expect(page.locator('.pic-row img')).toHaveAttribute('src', /milk/);
  await expect(page.getByText('Picked from the name')).toBeVisible();
  await page.locator('.form-row input[type="number"]').first().fill('2000');
  await expect(page.locator('.sheet input[value="6001234567890"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'Save product' }).click();

  await page.locator('input.search').fill('');
  await scan();
  await expect(page.locator('.cart-bar')).toContainText('1 item');
  await expect(page.locator('.cart-bar')).toContainText('2,000');
});

test('a scanned barcode can be put on a product already in the list', async ({ page }) => {
  const errors = await openApp(page);
  const search = page.getByPlaceholder('Name or barcode');
  await search.fill('6009998887776');
  await search.press('Enter');
  await page.getByRole('button', { name: 'It is already in my list' }).click();
  await page.getByPlaceholder('Product name').fill('sugar');
  await page.getByPlaceholder('Product name').press('Enter'); // must not save the form
  await page.locator('.link-row', { hasText: 'Sugar' }).click();
  await expect(page.getByText('Barcode saved on Sugar')).toBeVisible();
  await expect(page.locator('.sheet')).toHaveCount(0);

  await search.fill('6009998887776');
  await search.press('Enter');
  await expect(page.locator('.cart-bar')).toContainText('1 item');
  expect(errors).toEqual([]);
});

test('paid in shillings in a dollar shop: the receipt shows the same change as the checkout', async ({ page }) => {
  await catchPrintAndLinks(page);
  await openApp(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: /Money and payments/ }).click();
  await page.locator('.pick-row').first().click();
  await page.locator('.country-list button', { hasText: 'Somaliland' }).click();
  await page.locator('.rate-row input').first().fill('3700');
  await page.locator('.rate-row input').last().fill('8500');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.money-summary')).toContainText('US dollar');
  await switchOnReceipts(page, false);

  await product(page, 'Bread').click(); // UGX 5,500 = $1.49 = Sh.SL 12,665
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.locator('.segmented.cur button').nth(1).click();
  await page.getByRole('button', { name: '50,000', exact: true }).click();
  await expect(page.locator('.pay-result')).toContainText('37,335');
  await page.locator('.receipt-choice').getByRole('button', { name: /WhatsApp/ }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await page.getByRole('button', { name: /Open WhatsApp/ }).click();
  const link = await page.evaluate(() => decodeURIComponent((window as unknown as { opened: string[] }).opened[0]));
  expect(link).toContain('Paid: Sh.SL 50,000 · Cash\nChange given: Sh.SL 37,335');
});

// A client pays only part: the receipt shows the bill, what was paid, and what
// the shop demands, on the screen and in the WhatsApp message.
for (const so of [false, true]) {
  test(`without a printer, a part-paid sale shows bill, paid and demand${so ? ' in Somali' : ''}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await catchPrintAndLinks(page);
    await openApp(page);
    await switchOnReceipts(page, false);
    await product(page, 'Bread').click(); // 5,500
    await page.locator('.cart-bar').click();
    await page.getByRole('button', { name: 'Next: payment' }).click();
    await page.getByRole('button', { name: /Client/ }).click();
    await page.getByRole('button', { name: '+ Add new client' }).click();
    await page.getByPlaceholder('Client name').fill('Asha');
    await page.getByRole('button', { name: 'Save client' }).click();
    await page.getByRole('button', { name: '5,000', exact: true }).click();
    await page.locator('.receipt-choice').getByRole('button', { name: /WhatsApp/ }).click();
    await page.getByRole('button', { name: /Confirm · You demand/ }).click();
    const paper = page.locator('.receipt-paper');
    await expect(paper).toContainText('BILLUGX 5,500');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    if (so) await page.evaluate(() => localStorage.setItem('dukaan.lang', 'so'));
    if (so) await page.reload();

    // Opened again from the Report.
    await page.locator('nav button').nth(3).click();
    await page.locator('.sale-row').first().click();
    await page.locator('.sale-sheet').getByRole('button', { name: so ? /Rasiid/ : /Receipt/ }).click();
    const words = so ? ['Biil', 'La bixiyay', 'Lagugu leeyahay'] : ['Bill', 'Paid', 'Demand'];
    await expect(paper).toContainText(`${words[0].toUpperCase()}UGX 5,500`);
    await expect(paper).toContainText('UGX 5,000');
    await expect(paper).toContainText(`${words[2].toUpperCase()}UGX 500`);
    await page.screenshot({ path: `test-results/receipt-demand${so ? '-so' : ''}.png` });
    await page.locator('.receipt-sheet .whatsapp-button').click();
    await page.locator('.sheet .whatsapp-button').last().click();
    const link = await page.evaluate(() => decodeURIComponent((window as unknown as { opened: string[] }).opened[0]));
    expect(link).toMatch(new RegExp(`\\*${words[0]}: UGX 5,500\\*\\n${words[1]}: UGX 5,000 · .+\\n\\*${words[2]}: UGX 500\\*`));
  });
}

test('the words on the receipt are kept when another tab is tapped straight after typing', async ({ page }) => {
  await openApp(page);
  await switchOnReceipts(page, false);
  await tab(page, 'More');
  await page.getByRole('button', { name: /Receipts/ }).click();
  await page.getByLabel('Words at the bottom').fill('Mahadsanid');
  // Like an iPhone: the tap does not take the cursor out of the box.
  await page.evaluate(() => document.querySelector<HTMLButtonElement>('nav button')!.click());
  await expect(product(page, 'Bread')).toBeVisible();
  await tab(page, 'More');
  await page.getByRole('button', { name: /Receipts/ }).click();
  await expect(page.getByLabel('Words at the bottom')).toHaveValue('Mahadsanid');
});
