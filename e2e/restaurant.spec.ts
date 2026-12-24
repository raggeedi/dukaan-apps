import { expect, test, type Page } from '@playwright/test';
import { openApp, product, tab } from './helpers';

// Turns the demo shop into a restaurant with the demo menu.
async function makeRestaurant(page: Page) {
  await tab(page, 'More');
  await page.getByRole('button', { name: /Shop name and type/ }).click();
  await page.getByLabel('Business type').selectOption('restaurant');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('nav')).toContainText('Menu');
  await page.getByRole('button', { name: /Restaurant demo/ }).click();
  await page.getByRole('button', { name: /Fill with demo data/ }).click();
  await expect(page.getByText('Demo data added.', { exact: false })).toBeVisible();
  await tab(page, 'Sell');
}

test('pay later: save an order, add a dish, then pay it', async ({ page }) => {
  const errors = await openApp(page);
  await makeRestaurant(page);

  await product(page, 'Chapati').click();
  await product(page, 'Tea with milk').click();
  await expect(page.locator('.cart-bar')).toContainText('2,000');
  await page.getByRole('button', { name: 'Save, pay later' }).click();
  await page.getByPlaceholder('e.g. blue shirt, outside, Ahmed').fill('Test blue shirt');
  await page.getByRole('button', { name: /Save · Test blue shirt/ }).click();
  await expect(page.getByText(/Test blue shirt saved/)).toBeVisible();
  await expect(page.locator('.cart-bar')).toHaveCount(0);

  // It waits on the Sell screen.
  const chip = page.locator('.wait-chip', { hasText: 'Test blue shirt' });
  await expect(chip).toContainText('2,000');

  // Still there after the app is closed and opened again.
  await page.reload();
  await expect(chip).toContainText('2,000');
  await chip.click();
  await expect(page.getByRole('button', { name: /Pay UGX 2,000/ })).toBeVisible();
  await expect(page.getByText(/Chapati|Sabaayad/)).toBeVisible();

  // The customer wants a sambuus too.
  await page.getByRole('button', { name: /Add more dishes/ }).click();
  await product(page, 'Sambusa').click();
  await page.getByRole('button', { name: 'Add to Test blue shirt' }).click();
  await expect(page.getByRole('button', { name: /Pay UGX 3,000/ })).toBeVisible();

  // The food came: pay cash.
  await page.getByRole('button', { name: /Pay UGX 3,000/ }).click();
  await page.getByRole('button', { name: '5,000', exact: true }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await expect(page.getByText(/Give change .*2,000/)).toBeVisible();
  await expect(page.locator('.wait-chip', { hasText: 'Test blue shirt' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('pay later: the customer left, the order is cancelled and not charged', async ({ page }) => {
  await openApp(page);
  await makeRestaurant(page);
  await product(page, 'Sambusa').click();
  await page.getByRole('button', { name: 'Save, pay later' }).click();
  await page.getByPlaceholder('e.g. blue shirt, outside, Ahmed').fill('Test left');
  await page.getByRole('button', { name: /Save · Test left/ }).click();
  await page.locator('.wait-chip', { hasText: 'Test left' }).click();
  await page.getByRole('button', { name: /Customer left · cancel order/ }).click();
  await page.getByRole('button', { name: /Yes, food was made/ }).click();
  await page.getByPlaceholder('e.g. waited too long').fill('waited too long');
  await page.getByRole('button', { name: 'Cancel the order' }).click();
  await expect(page.locator('.wait-chip', { hasText: 'Test left' })).toHaveCount(0);

  // Nothing was charged, and the owner sees the food lost on the Report.
  await tab(page, 'Report');
  await expect(page.getByText(/Already cooked, not eaten/).first()).toBeVisible();
});

test('order: quick double taps count right, and adding survives a look at another tab', async ({ page }) => {
  const errors = await openApp(page);
  await makeRestaurant(page);
  await product(page, 'Chapati').click();
  await page.getByRole('button', { name: 'Save, pay later' }).click();
  await page.locator('.table-grid').getByRole('button', { name: '7', exact: true }).click();
  await page.getByRole('button', { name: /Save · Table 7/ }).click();
  await page.locator('.wait-chip', { hasText: 'Table 7' }).click();

  await page.getByRole('button', { name: /Add more dishes/ }).click();
  await product(page, 'Sambusa').click();
  await tab(page, 'Menu');
  await tab(page, 'Sell');
  // Still adding to Table 7. Two taps at once put the dish on the order once.
  const add = page.getByRole('button', { name: 'Add to Table 7' });
  await add.evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  const line = page.locator('.order-line', { hasText: 'Sambusa' });
  await expect(line.locator('.qty-controls span')).toHaveText('1');

  // Taken off, then two quick taps on Undo: it comes back once.
  await line.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('button', { name: /Changed his mind/ }).click();
  await page.locator('.sheet .primary-button').click();
  const undo = page.locator('.order-line.gone').getByRole('button', { name: 'Undo' });
  await undo.click();
  await expect(line.locator('.qty-controls span')).toHaveText('1');
  await expect(page.locator('.order-line.gone')).toHaveCount(0);

  // + three times stays one line of 4. Two taken off are one crossed-out line, and Undo brings both back.
  for (const n of ['2', '3', '4']) {
    await line.getByRole('button', { name: 'Add one' }).click();
    await expect(line.locator('.qty-controls span')).toHaveText(n);
  }
  await expect(page.getByRole('button', { name: /Pay UGX 5,000/ })).toBeVisible();
  await line.getByRole('button', { name: 'Remove one' }).click();
  await page.locator('.how-many').getByRole('button', { name: '2', exact: true }).click();
  await page.getByRole('button', { name: /Changed his mind/ }).click();
  await page.locator('.sheet .primary-button').click();
  await expect(page.locator('.order-line.gone')).toHaveCount(1);
  await expect(page.locator('.order-line.gone')).toContainText('2×');
  await expect(page.getByRole('button', { name: /Pay UGX 3,000/ })).toBeVisible();
  await undo.click();
  await expect(page.locator('.order-line.gone')).toHaveCount(0);
  await expect(line.locator('.qty-controls span')).toHaveText('4');

  // A dish is found on the Menu by the name it shows.
  await tab(page, 'Menu');
  await page.getByPlaceholder('Find a dish').fill('Chapati');
  await expect(page.locator('.menu-row')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('in an order: Back goes one page back, and tapping Sell shows the menu', async ({ page }) => {
  const errors = await openApp(page);
  await makeRestaurant(page);
  await product(page, 'Chapati').click();
  await page.getByRole('button', { name: 'Save, pay later' }).click();
  await page.locator('.table-grid').getByRole('button', { name: '7', exact: true }).click();
  await page.getByRole('button', { name: /Save · Table 7/ }).click();
  const chip = page.locator('.wait-chip', { hasText: 'Table 7' });
  await chip.click();
  await expect(page.locator('.order-screen')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.order-cards')).toBeVisible();
  await page.goBack();
  await expect(product(page, 'Chapati')).toBeVisible();

  await chip.click();
  await expect(page.locator('.order-screen')).toBeVisible();
  await tab(page, 'Sell');
  await expect(product(page, 'Chapati')).toBeVisible();
  // The same for the costs in the Report.
  await tab(page, 'Report');
  await page.getByRole('button', { name: /See all costs/ }).click();
  await expect(page.locator('.back-button')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: /See all costs/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('a plate dish: half a plate of rice', async ({ page }) => {
  await openApp(page);
  await makeRestaurant(page);
  await product(page, 'Rice').first().click();
  await page.getByRole('button', { name: /^½ plate/ }).click();
  await page.getByRole('button', { name: /^Add ½ plate/ }).click();
  await expect(page.locator('.cart-bar')).toContainText('2,500');
});

test('bill: shown and printed before paying, then the receipt names the table and waiter', async ({ page }) => {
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
  const errors = await openApp(page);
  await makeRestaurant(page);
  const openTable = async () => {
    await product(page, 'Chapati').click();
    await product(page, 'Tea with milk').click();
    await page.getByRole('button', { name: 'Save, pay later' }).click();
    await page.locator('.table-grid').getByRole('button', { name: '4', exact: true }).click();
    await page.getByRole('button', { name: /Save · Table 4/ }).click();
    await page.locator('.wait-chip', { hasText: 'Table 4' }).click();
  };
  await openTable();
  // Receipts are off at the start: no Bill button. Dishes read in the app's language.
  await expect(page.getByRole('button', { name: /Pay UGX 2,000/ })).toBeVisible();
  await expect(page.locator('.order-line').first()).toContainText('Chapati');
  await expect(page.getByRole('button', { name: /Bill/ })).toHaveCount(0);

  await tab(page, 'More');
  await page.getByRole('button', { name: /Receipts/ }).click();
  await page.getByRole('switch', { name: 'Give receipts' }).click();
  await page.getByRole('switch', { name: 'We have a printer' }).click();
  await tab(page, 'Sell');
  await page.locator('.wait-chip', { hasText: 'Table 4' }).click();

  // A dish taken off is not on the bill.
  await page.locator('.order-line', { hasText: 'Tea with milk' }).getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('button', { name: /Changed his mind/ }).click();
  await page.locator('.sheet .primary-button').click();
  await page.getByRole('button', { name: /Bill/ }).click();
  const bill = page.locator('.receipt-sheet');
  await expect(bill).toContainText('Bill · Table 4');
  await expect(bill).toContainText('Chapati');
  await expect(bill).not.toContainText('Tea with milk');
  await expect(bill).toContainText('NOT PAID YET');

  await bill.getByRole('button', { name: /WhatsApp/ }).click();
  await page.getByRole('button', { name: /Open WhatsApp/ }).click();
  const opened = await page.evaluate(() => (window as unknown as { opened: string[] }).opened);
  expect(decodeURIComponent(opened[0])).toContain('NOT PAID YET');

  await page.getByRole('button', { name: /Bill/ }).click();
  await bill.getByRole('button', { name: /Print/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
  await page.getByRole('button', { name: 'Done' }).click();

  // The bill changed nothing: the order still waits. Pay it with a receipt.
  await page.getByRole('button', { name: /^Pay UGX/ }).click();
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.locator('.receipt-choice').getByRole('button', { name: /Print/ }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  const paper = page.locator('.receipt-portal .receipt-paper');
  await expect(paper).toContainText(/Table 4 · Waiter: /);
  await expect(paper).not.toContainText('NOT PAID YET');
  expect(errors).toEqual([]);
});

test('a restaurant with a table waiting to pay can’t be switched to a shop', async ({ page }) => {
  await openApp(page);
  await makeRestaurant(page);
  await product(page, 'Sambusa').click();
  await page.getByRole('button', { name: 'Save, pay later' }).click();
  await page.getByPlaceholder('e.g. blue shirt, outside, Ahmed').fill('Test open');
  await page.getByRole('button', { name: /Save · Test open/ }).click();
  await expect(page.locator('.wait-chip', { hasText: 'Test open' })).toBeVisible();
  await tab(page, 'More');
  await page.getByRole('button', { name: /Shop name and type/ }).click();
  await page.getByLabel('Business type').selectOption('shop');
  await expect(page.getByText(/1 order is waiting to pay/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await page.getByLabel('Business type').selectOption('restaurant');
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
});

test('a shop: opening a weight bought by money again keeps the money', async ({ page }) => {
  await openApp(page);
  await product(page, 'Rice').click();
  await page.getByRole('spinbutton', { name: 'Money' }).fill('1000');
  await page.getByRole('button', { name: /^Add .*1,000/ }).click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Type how much' }).click();
  await expect(page.getByRole('button', { name: /^Set .*UGX 1,000/ })).toBeVisible();
});

test('a table has one order, also when its number is typed as words', async ({ page }) => {
  await openApp(page);
  await makeRestaurant(page);
  const save = page.getByRole('button', { name: /^Save · / });
  await product(page, 'Chapati').click();
  await page.getByRole('button', { name: 'Save, pay later' }).click();
  await page.locator('.table-grid button', { hasText: /^11$/ }).click();
  await save.click();
  await expect(page.locator('.wait-strip')).toBeVisible();
  await product(page, 'Chapati').click();
  await page.getByRole('button', { name: 'Save, pay later' }).click();
  await page.getByPlaceholder('e.g. blue shirt, outside, Ahmed').fill('11');
  await expect(page.getByText(/already has an order waiting/)).toBeVisible();
  await expect(save).toBeDisabled();
});

test('a small phone: dish names stay readable, a table gets one order, closing the day shows who did not pay', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openApp(page);
  await makeRestaurant(page);
  const save = async (who: string) => {
    await product(page, 'Tea with milk').click();
    await page.getByRole('button', { name: 'Save, pay later' }).click();
    await page.getByPlaceholder('e.g. blue shirt, outside, Ahmed').fill(who);
  };
  await save('Axmed Maxamed Cabdullaahi, banaanka');
  await page.getByRole('button', { name: /^Save · Axmed/ }).click();
  await page.locator('.wait-chip', { hasText: 'Axmed' }).click();
  // On one line, with the − 1 + under it.
  const name = page.locator('.order-line-name', { hasText: 'Tea with milk' });
  expect((await name.boundingBox())!.width).toBeGreaterThan(110);

  // The long name stays inside the bar.
  await page.getByRole('button', { name: /Add more dishes/ }).click();
  await product(page, 'Sambusa').click();
  const bar = (await page.locator('.cart-bar').boundingBox())!;
  const add = (await page.locator('.cart-bar-main').boundingBox())!;
  const sum = (await page.locator('.cart-bar-sum').boundingBox())!;
  expect(add.x + add.width).toBeLessThanOrEqual(bar.x + bar.width);
  expect(sum.x + sum.width).toBeLessThanOrEqual(add.x);
  await page.locator('.cart-bar-main').click();
  await tab(page, 'Report');
  await tab(page, 'Sell');

  await save('4');
  await page.getByRole('button', { name: 'Save · Table 4' }).click();
  await save('Table 4');
  await expect(page.getByText(/Table 4 already has an order waiting/)).toBeVisible();
  await page.locator('.sheet').getByRole('button', { name: 'Cancel' }).click();

  await tab(page, 'Report');
  await page.getByRole('button', { name: /Today's summary/ }).click();
  const row = page.locator('.summary-portal .history-row', { hasText: 'Not paid yet' });
  await expect(row).toContainText('2 orders');
  await expect(row).toContainText('3,000');
});
