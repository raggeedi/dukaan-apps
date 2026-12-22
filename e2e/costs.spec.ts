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

test('restaurant costs: own type, details, monthly rent, change and remove', async ({ page }) => {
  const errors = await openApp(page);
  page.on('dialog', (d) => d.accept());
  await makeRestaurant(page);

  // Rent once a month: each day carries 1/30 of it.
  await page.getByRole('button', { name: /Monthly costs/ }).click();
  await page.locator('.cost-types .cost-row', { hasText: 'Rent' }).locator('.cost-row-text').click();
  await page.locator('.sheet label', { hasText: 'Amount each month' }).locator('input').fill('300000');
  await page.getByRole('button', { name: 'Save type' }).click();
  await expect(page.locator('.cost-types .cost-row', { hasText: 'Rent' })).toContainText('300,000');
  await expect(page.locator('.cost-types')).toContainText('UGX 10,000 a day');

  // A new type of cost, made from Add a cost, with how much and price each.
  await tab(page, 'Report');
  await page.getByRole('button', { name: /Add a cost/ }).click();
  await page.getByRole('button', { name: /New type/ }).click();
  await page.getByPlaceholder('e.g. Camel meat, Boda delivery').fill('Generator fuel');
  await page.locator('.sheet .chip', { hasText: 'litre' }).click();
  await page.locator('.sheet label', { hasText: 'Usual price of 1 litre' }).locator('input').fill('6500');
  await page.locator('.sheet label', { hasText: 'Usual seller' }).locator('input').fill('Total station');
  await page.getByRole('button', { name: 'Save type' }).click();
  await expect(page.locator('.cost-kinds button.active')).toContainText('Generator fuel');
  await page.locator('.cost-sheet label', { hasText: 'How much' }).locator('input').fill('3');
  await expect(page.locator('.cost-sheet .big-input')).toHaveValue('19500');
  await expect(page.locator('.cost-sheet label', { hasText: 'Paid to' }).locator('input')).toHaveValue('Total station');
  await page.getByRole('button', { name: 'Save · UGX 19,500' }).click();
  await expect(page.getByText('Generator fuel saved · UGX 19,500')).toBeVisible();

  // Profit takes off the cost and today's share of the rent.
  const card = page.locator('.profit-math');
  await expect(card.locator('.math-line', { hasText: 'Costs written down' })).toContainText('19,500');
  await expect(card.locator('.math-line', { hasText: 'Share of monthly costs' })).toContainText('10,000');

  // The Costs page lists it; one cost shows everything, and can be changed.
  await page.getByRole('button', { name: /See all costs/ }).click();
  await expect(page.locator('.cost-bar', { hasText: 'Generator fuel' })).toContainText('19,500');
  await page.locator('.cost-row', { hasText: 'Generator fuel' }).click();
  await expect(page.locator('.cost-detail')).toContainText('3 litre × 6,500');
  await expect(page.locator('.cost-detail')).toContainText('Total station');
  await page.getByRole('button', { name: /Change/ }).click();
  await page.locator('.cost-sheet label', { hasText: 'How much' }).locator('input').fill('4');
  await page.getByRole('button', { name: 'Save · UGX 26,000' }).click();
  await expect(page.locator('.cost-row', { hasText: 'Generator fuel' })).toContainText('26,000');

  // Remove it.
  await page.locator('.cost-row', { hasText: 'Generator fuel' }).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.locator('.cost-row', { hasText: 'Generator fuel' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a cost that was owed leaves the drawer when it is paid; Pay now asks where the money came from', async ({ page }) => {
  const errors = await openApp(page);
  await makeRestaurant(page);
  const openSummary = async () => {
    await tab(page, 'Report');
    await page.getByRole('button', { name: /Today's summary/ }).click();
  };
  const taken = page.locator('.summary-portal .history-row', { hasText: 'Taken from the drawer for costs' });

  // Picking another type replaces what the first one filled in.
  await page.getByRole('button', { name: /Monthly costs/ }).click();
  await page.locator('.cost-types .cost-row', { hasText: 'Rent' }).locator('.cost-row-text').click();
  await page.locator('.sheet label', { hasText: 'Amount each month' }).locator('input').fill('300000');
  await page.locator('.sheet label', { hasText: 'Paid to' }).locator('input').fill('Landlord');
  await page.getByRole('button', { name: 'Save type' }).click();
  await tab(page, 'Report');
  await page.getByRole('button', { name: /Add a cost/ }).click();
  await page.locator('.cost-kinds button', { hasText: 'Rent' }).click();
  await expect(page.locator('.cost-sheet .big-input')).toHaveValue('300000');
  await page.locator('.cost-kinds button', { hasText: 'Gas / charcoal' }).click();
  await expect(page.locator('.cost-sheet .big-input')).toHaveValue('');
  await expect(page.locator('.cost-sheet label', { hasText: 'Paid to' }).locator('input')).toHaveValue('');

  // Charcoal, owed: a cost today, but nothing out of the drawer yet.
  await page.locator('.cost-sheet .big-input').fill('15000');
  await page.locator('.cost-sheet .owed').click();
  await page.getByRole('button', { name: 'Save · UGX 15,000' }).click();
  await expect(page.locator('.profit-math .math-line', { hasText: 'Costs written down' })).toContainText('15,000');
  await openSummary();
  await expect(page.locator('.summary-portal')).toBeVisible();
  await expect(taken).toHaveCount(0);
  await page.locator('.summary-portal').getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: /See all costs/ }).click();
  await page.locator('.cost-row', { hasText: 'charcoal' }).click();
  await page.getByRole('button', { name: /Save payment · UGX 15,000/ }).click();
  await expect(page.locator('.cost-detail')).toContainText(/Cash · Paid /);
  await page.locator('.sheet').getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await openSummary();
  await expect(taken).toContainText('15,000');
  await page.locator('.summary-portal').getByRole('button', { name: 'Close' }).click();

  // Rent by phone money: paid, and the drawer doesn't change.
  await tab(page, 'More');
  await page.getByRole('button', { name: /Monthly costs/ }).click();
  await page.locator('.cost-row', { hasText: 'Rent' }).getByRole('button', { name: 'Pay now' }).click();
  await expect(page.locator('.cost-sheet .big-input')).toHaveValue('300000');
  await page.locator('.cost-sheet').getByRole('button', { name: /MTN/ }).click();
  await page.getByRole('button', { name: 'Save · UGX 300,000' }).click();
  await expect(page.locator('.cost-row', { hasText: 'Rent' })).toContainText('Paid ');
  await openSummary();
  await expect(taken).toContainText('15,000');
  await expect(taken).not.toContainText('315,000');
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
  await page.getByRole('button', { name: /Monthly costs/ }).click();
  await page.locator('.cost-types .cost-row', { hasText: 'Rent' }).locator('.cost-row-text').click();
  await page.locator('.sheet label', { hasText: 'Amount each month' }).locator('input').fill('300000');
  await page.getByRole('button', { name: 'Save type' }).click();

  // The menu: a full plate 10,000 (costs 6,000), and a tea with no cost.
  await tab(page, 'Menu');
  await page.getByRole('button', { name: /New dish/ }).click();
  await page.locator('.sheet label', { hasText: 'Name' }).locator('input').fill('Test plate');
  await page.locator('.sheet label', { hasText: 'Price of a full plate' }).locator('input').fill('10000');
  await page.locator('.sheet label', { hasText: 'Cost of a full plate' }).locator('input').fill('6000');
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

  // Costs: market 1,500 and charcoal 2,000 in cash, other 3,000 owed, rent paid by phone money.
  await tab(page, 'Report');
  const addCost = async (type: string, amount: string, from?: RegExp) => {
    await page.getByRole('button', { name: /Add a cost/ }).click();
    await page.locator('.cost-kinds button', { hasText: type }).click();
    await page.locator('.cost-sheet .big-input').fill(amount);
    if (from) await page.locator('.cost-sheet').getByRole('button', { name: from }).click();
    await page.locator('.cost-sheet .primary-button').click();
    await expect(page.locator('.cost-sheet')).toHaveCount(0);
  };
  await addCost('Market / food', '1500');
  await addCost('Gas / charcoal', '2000');
  await addCost('Other', '3000', /we owe them/);
  await addCost('Rent', '300000', /MTN/);

  // Sales 6,000 + 10,000 + 10,000. Food ½ + 1 + 1 plates × 6,000. Lost 1 plate.
  // Written down 2,000 + 3,000 (not the market, not the rent). Rent 300,000 ÷ 30.
  const line = (words: string) => page.locator('.profit-math .math-line', { hasText: words });
  const profitCard = async () => {
    await expect(line('Sales')).toContainText('26,000');
    await expect(line('Food cost (from your menu)')).toContainText('15,000');
    await expect(line('Market shopping')).toContainText('1,500');
    await expect(line('Food cooked but not paid for')).toContainText('6,000');
    await expect(line('Costs written down')).toContainText('− 5,000');
    await expect(line('Share of monthly costs')).toContainText('− 10,000');
    await expect(page.locator('.profit-math .total')).toContainText('-UGX 10,000');
  };
  await profitCard();
  await expect(page.locator('.kpi.profit')).toContainText('You lost money');
  await expect(page.getByText(/1 dish sold has no cost on the Menu/)).toBeVisible();
  // It only started today: 30 days carries one day of rent, not a month.
  await page.getByRole('button', { name: '30 days' }).click();
  await profitCard();
  // The Costs page opens on the same period, with the same profit.
  await page.getByRole('button', { name: /See all costs/ }).click();
  await expect(page.locator('.hero-seg .active')).toHaveText('30 days');
  await expect(page.locator('.costs-today')).toContainText('−UGX 10k');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Today', exact: true }).click();

  // The drawer: 6,000 + 4,000 in, 1,500 + 2,000 out.
  await page.getByRole('button', { name: /Today's summary/ }).click();
  const summary = page.locator('.summary-portal');
  await expect(summary.locator('.history-row', { hasText: 'Cash taken in' })).toContainText('10,000');
  await expect(summary.locator('.history-row', { hasText: 'Should be in the drawer' })).toContainText('UGX 6,500');
  await expect(summary.locator('.summary-total')).toContainText('-UGX 10,000');
  await summary.getByRole('button', { name: 'Close' }).click();
  await tab(page, 'Sell');
  await expect(page.locator('.today')).toContainText('UGX 6,500');
  expect(errors).toEqual([]);
});
