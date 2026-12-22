import { expect, test, type Page } from '@playwright/test';
import { openApp, tab } from './helpers';

// Turns the demo shop into a restaurant (no demo bills, so the numbers are easy).
async function makeRestaurant(page: Page) {
  await tab(page, 'More');
  await page.getByRole('button', { name: /Shop name and type/ }).click();
  await page.getByLabel('Business type').selectOption('restaurant');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('nav')).toContainText('Menu');
}

const daysInMonth = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
};
const money = (n: number) => n.toLocaleString('en-US');
const ugx = (n: number) => (n < 0 ? `-UGX ${money(-n)}` : `UGX ${money(n)}`);

test('a daily cost with a name of your own, paid by mobile money; change and remove it', async ({ page }) => {
  const errors = await openApp(page);
  page.on('dialog', (d) => d.accept());
  await makeRestaurant(page);

  // "＋ Other": the owner types a name, and it is kept for next time.
  await tab(page, 'Report');
  await page.getByRole('button', { name: /Add a cost/ }).click();
  await expect(page.locator('.cost-sheet .segmented .active')).toContainText('Daily');
  await page.locator('.cost-chips .chip', { hasText: 'Other' }).click();
  await page.getByPlaceholder('e.g. Camel meat, Boda delivery').fill('Generator fuel');
  await page.locator('.cost-sheet .big-input').fill('19500');
  await page.locator('.cost-sheet').getByRole('button', { name: /MTN/ }).click();
  await page.locator('.cost-sheet label', { hasText: 'Note' }).locator('input').fill('3 litres');
  await page.getByRole('button', { name: 'Save · UGX 19,500' }).click();
  await expect(page.getByText('Generator fuel saved · UGX 19,500')).toBeVisible();

  // Profit takes it off, as mobile money.
  const daily = page.locator('.profit-math .math-line', { hasText: 'Daily costs' });
  await expect(daily).toContainText('− 19,500');
  await expect(daily).toContainText('Mobile money 19,500');

  // The name is a chip now, with the daily ones (not the monthly ones).
  await page.getByRole('button', { name: /Add a cost/ }).click();
  await expect(page.locator('.cost-chips .chip', { hasText: 'Generator fuel' })).toBeVisible();
  await page.locator('.cost-sheet .segmented').getByRole('button', { name: /Monthly/ }).click();
  await expect(page.locator('.cost-chips .chip', { hasText: 'Generator fuel' })).toHaveCount(0);
  await expect(page.locator('.cost-chips .chip', { hasText: 'Rent' })).toBeVisible();
  await page.locator('.cost-sheet').getByRole('button', { name: 'Cancel' }).click();

  // The Costs page: the Daily tab lists it with where the money came from.
  await page.getByRole('button', { name: /See all costs/ }).click();
  const row = page.locator('.cost-row', { hasText: 'Generator fuel' });
  await expect(row).toContainText('19,500');
  await expect(row).toContainText('MTN MoMo');
  await expect(row).toContainText('3 litres');
  await expect(page.locator('.cost-kpis')).toContainText('19,500');
  await row.click();
  await page.getByRole('button', { name: /Change/ }).click();
  await page.locator('.cost-sheet .big-input').fill('26000');
  await page.getByRole('button', { name: 'Save · UGX 26,000' }).click();
  await expect(row).toContainText('26,000');

  await row.click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(row).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a monthly cost is shared over the days of its month; cash and mobile money leave the right place', async ({ page }) => {
  const errors = await openApp(page);
  await makeRestaurant(page);
  await tab(page, 'Report');

  // Rent, from the drawer. Charcoal, by Airtel Money.
  await page.getByRole('button', { name: /Add a cost/ }).click();
  await page.locator('.cost-sheet .segmented').getByRole('button', { name: /Monthly/ }).click();
  await page.locator('.cost-chips .chip', { hasText: 'Rent' }).click();
  await page.locator('.cost-sheet .big-input').fill('300000');
  await page.getByRole('button', { name: 'Save · UGX 300,000' }).click();
  await page.getByRole('button', { name: /Add a cost/ }).click();
  await page.locator('.cost-chips .chip', { hasText: 'Gas / charcoal' }).click();
  await page.locator('.cost-sheet .big-input').fill('15000');
  await page.locator('.cost-sheet').getByRole('button', { name: /Airtel/ }).click();
  await page.getByRole('button', { name: 'Save · UGX 15,000' }).click();
  await expect(page.locator('.cost-sheet')).toHaveCount(0);

  // Today carries one day of the rent, not all of it.
  const share = Math.round(300000 / daysInMonth());
  const monthly = page.locator('.profit-math .math-line', { hasText: 'Monthly costs' });
  await expect(monthly).toContainText(`− ${money(share)}`);
  await expect(monthly).toContainText(`300,000 this month ÷ ${daysInMonth()} days`);
  await expect(page.locator('.profit-math .math-line', { hasText: 'Daily costs' })).toContainText('− 15,000');

  // The rent came out of the drawer; the charcoal off the phone.
  await page.getByRole('button', { name: /Today's summary/ }).click();
  const summary = page.locator('.summary-portal');
  await expect(summary.locator('.history-row', { hasText: 'Taken from the drawer for costs' })).toContainText('300,000');
  await expect(summary.locator('.history-row', { hasText: 'Paid by mobile money' })).toContainText('15,000');
  await summary.getByRole('button', { name: 'Close' }).click();

  // The Monthly tab: this month's rent and what it is a day; last month has none.
  await page.getByRole('button', { name: /See all costs/ }).click();
  await page.locator('.hero-seg').getByRole('button', { name: 'Monthly' }).click();
  await expect(page.locator('.cost-row', { hasText: 'Rent' })).toContainText('300,000');
  await expect(page.locator('.per-day')).toContainText(`About ${money(share)} a day (÷ ${daysInMonth()} days)`);
  await expect(page.locator('.cost-row', { hasText: 'charcoal' })).toHaveCount(0);
  await page.locator('.month-nav').getByRole('button', { name: 'Back' }).click();
  await expect(page.getByText(/No monthly costs written down for this month/)).toBeVisible();
  await expect(page.locator('.month-nav').getByRole('button', { name: 'Next' })).toBeEnabled();
  expect(errors).toEqual([]);
});

test('waiters and cashiers do not see costs or profit', async ({ page }) => {
  await openApp(page);
  await makeRestaurant(page);
  await page.getByRole('button', { name: /Staff/ }).click();
  await page.getByPlaceholder('Name', { exact: true }).fill('Test Hodan');
  await page.getByPlaceholder('PIN', { exact: true }).fill('4321');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: /Switch user/ }).click();
  await page.locator('.client-row', { hasText: 'Test Hodan' }).click();
  await page.locator('.pin-input').fill('4321');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await tab(page, 'Report');
  await expect(page.locator('.kpis')).toBeVisible();
  await expect(page.getByRole('button', { name: /Add a cost/ })).toHaveCount(0);
  await expect(page.locator('.profit-math')).toHaveCount(0);
  await expect(page.locator('.kpi.profit')).toHaveCount(0);
});

// One whole day in a new restaurant, with every number worked out by hand.
test('a day of sales, credit, food lost and costs adds up everywhere', async ({ page }) => {
  const errors = await openApp(page);
  // A real restaurant, just started: no demo sales, clients or dishes.
  await tab(page, 'More');
  await page.getByRole('button', { name: /Clear demo sales/ }).click();
  await page.getByRole('button', { name: 'Clear demo data' }).click();
  await page.getByText('Also delete the demo products').click();
  await page.getByRole('button', { name: 'Yes, delete it' }).click();
  await expect(page.getByRole('button', { name: /Clear demo sales/ })).toHaveCount(0);
  await makeRestaurant(page);

  // The menu: a full plate 10,000 and a tea 1,000. Dishes have no cost.
  await tab(page, 'Menu');
  await page.getByRole('button', { name: /New dish/ }).click();
  await expect(page.locator('.sheet label', { hasText: 'Cost' })).toHaveCount(0);
  await page.locator('.sheet label', { hasText: 'Name' }).locator('input').fill('Test plate');
  await page.locator('.sheet label', { hasText: 'Price of a full plate' }).locator('input').fill('10000');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByRole('button', { name: /New dish/ }).click();
  await page.locator('.sheet label', { hasText: 'Name' }).locator('input').fill('Test tea');
  await page.getByRole('button', { name: 'One by one' }).click();
  await page.locator('.sheet label', { hasText: 'Price' }).locator('input').fill('1000');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await tab(page, 'Sell');
  const plate = async (size: string) => {
    await page.locator('.product-card', { hasText: 'Test plate' }).click();
    await page.getByRole('button', { name: new RegExp(`^${size} plate`) }).click();
    await page.getByRole('button', { name: new RegExp(`^Add ${size} plate`) }).click();
  };
  const toCheckout = async () => {
    await page.getByRole('button', { name: 'Pay now' }).click();
    await page.getByRole('button', { name: 'Next: payment' }).click();
  };
  const saveFor = async (table: string) => {
    await page.getByRole('button', { name: 'Save, pay later' }).click();
    await page.locator('.table-grid').getByRole('button', { name: table, exact: true }).click();
    await page.getByRole('button', { name: `Save · Table ${table}` }).click();
    await page.locator('.wait-chip', { hasText: `Table ${table}` }).click();
  };

  // 1. ½ plate and a tea, cash: 6,000.
  await plate('½');
  await page.locator('.product-card', { hasText: 'Test tea' }).click();
  await toCheckout();
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  // 2. A client's plate: 4,000 cash now, 6,000 in the book.
  await plate('1');
  await toCheckout();
  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: '+ Add new client' }).click();
  await page.getByPlaceholder('Client name').fill('Test Halima');
  await page.getByRole('button', { name: 'Save client' }).click();
  for (const key of ['4', '000']) await page.locator('.keypad').getByRole('button', { name: key, exact: true }).click();
  await page.getByRole('button', { name: /Confirm · You demand .*6,000/ }).click();
  // 3. Table 3: a plate, paid later by phone money.
  await plate('1');
  await saveFor('3');
  await page.getByRole('button', { name: /^Pay UGX 10,000/ }).click();
  await page.locator('.sheet').getByRole('button', { name: /MTN/ }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  // 4. Table 5: a plate cooked, then the customer left.
  await plate('1');
  await saveFor('5');
  await page.getByRole('button', { name: /Customer left · cancel order/ }).click();
  await page.getByRole('button', { name: /Yes, food was made/ }).click();
  await page.getByRole('button', { name: 'Cancel the order' }).click();

  // Daily costs: market 1,500 and charcoal 2,000 in cash, transport 3,000 by MTN.
  // Monthly: rent 300,000 by MTN.
  await tab(page, 'Report');
  const addCost = async (type: string, amount: string, from?: RegExp, monthly = false) => {
    await page.getByRole('button', { name: /Add a cost/ }).click();
    if (monthly) await page.locator('.cost-sheet .segmented').getByRole('button', { name: /Monthly/ }).click();
    await page.locator('.cost-chips .chip', { hasText: type }).click();
    await page.locator('.cost-sheet .big-input').fill(amount);
    if (from) await page.locator('.cost-sheet').getByRole('button', { name: from }).click();
    await page.locator('.cost-sheet .primary-button').click();
    await expect(page.locator('.cost-sheet')).toHaveCount(0);
  };
  await addCost('Market / food', '1500');
  await addCost('Gas / charcoal', '2000');
  await addCost('Transport', '3000', /MTN/);
  await addCost('Rent', '300000', /MTN/, true);

  // Sales 6,000 + 10,000 + 10,000 = 26,000. Daily costs 6,500.
  // Each day carries 300,000 ÷ the days in this month.
  const day = Math.round(300000 / daysInMonth());
  const line = (words: string) => page.locator('.profit-math .math-line', { hasText: words });
  const profitCard = async (share: number) => {
    await expect(line('Sales')).toContainText('26,000');
    await expect(line('Daily costs')).toContainText('− 6,500');
    await expect(line('Daily costs')).toContainText('Cash 3,500 · Mobile money 3,000');
    await expect(line('Monthly costs')).toContainText(`− ${money(share)}`);
    await expect(page.locator('.profit-math .total')).toContainText(ugx(19500 - share));
  };
  await profitCard(day);
  await expect(page.getByText(/has no cost on the Menu/)).toHaveCount(0);
  // 30 days: every day of this month so far carries its part (no rent was written for last month).
  await page.getByRole('button', { name: '30 days' }).click();
  const share30 = Math.round((300000 * Math.min(new Date().getDate(), 30)) / daysInMonth());
  await profitCard(share30);
  await page.getByRole('button', { name: 'Today', exact: true }).click();

  // The drawer: 6,000 + 4,000 in, 1,500 + 2,000 out. The phone: 10,000 in, 303,000 out.
  await page.getByRole('button', { name: /Today's summary/ }).click();
  const summary = page.locator('.summary-portal');
  await expect(summary.locator('.history-row', { hasText: 'Cash taken in' })).toContainText('10,000');
  await expect(summary.locator('.history-row', { hasText: 'Should be in the drawer' })).toContainText('UGX 6,500');
  await expect(summary.locator('.history-row', { hasText: 'Mobile money sales' })).toContainText('10,000');
  await expect(summary.locator('.history-row', { hasText: 'Paid by mobile money' })).toContainText('303,000');
  await expect(summary.locator('.summary-total')).toContainText(ugx(19500 - day));
  await summary.getByRole('button', { name: 'Close' }).click();
  await tab(page, 'Sell');
  await expect(page.locator('.today')).toContainText('UGX 6,500');
  expect(errors).toEqual([]);
});

test('a cashier on the owner’s phone does not see what was paid by phone', async ({ page }) => {
  await openApp(page);
  await makeRestaurant(page);
  await page.getByRole('button', { name: /Staff/ }).click();
  await page.getByPlaceholder('Name', { exact: true }).fill('Test Hodan');
  await page.getByPlaceholder('PIN', { exact: true }).fill('4321');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await tab(page, 'Report');
  await page.getByRole('button', { name: /Add a cost/ }).click();
  await page.locator('.cost-sheet .segmented').getByRole('button', { name: /Monthly/ }).click();
  await page.locator('.cost-chips .chip', { hasText: 'Staff pay' }).click();
  await page.locator('.cost-sheet .big-input').fill('700000');
  await page.locator('.cost-sheet').getByRole('button', { name: /MTN/ }).click();
  await page.locator('.cost-sheet .primary-button').click();
  const summary = page.locator('.summary-portal');
  await page.getByRole('button', { name: /Today's summary/ }).click();
  await expect(summary).toContainText('700,000');
  await summary.getByRole('button', { name: 'Close' }).click();
  await tab(page, 'More');
  await page.getByRole('button', { name: /Switch user/ }).click();
  await page.locator('.client-row', { hasText: 'Test Hodan' }).click();
  await page.locator('.pin-input').fill('4321');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await tab(page, 'Report');
  await page.getByRole('button', { name: /Today's summary/ }).click();
  await expect(summary).toContainText('Cash in the drawer');
  await expect(summary).not.toContainText('700,000');
});
