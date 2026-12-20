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
  await expect(page.getByText(/Food lost/).first()).toBeVisible();
});

test('a plate dish: half a plate of rice', async ({ page }) => {
  await openApp(page);
  await makeRestaurant(page);
  await product(page, 'Rice').first().click();
  await page.getByRole('button', { name: /^½ plate/ }).click();
  await page.getByRole('button', { name: /^Add ½ plate/ }).click();
  await expect(page.locator('.cart-bar')).toContainText('2,500');
});
