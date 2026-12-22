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
  await page.getByRole('button', { name: 'Back' }).click();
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
