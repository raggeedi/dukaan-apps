import { expect, test } from '@playwright/test';
import { openApp, tab } from './helpers';

// Debts from the shop's paper book: owed, but not a sale and not money today.
test('the owner copies the paper book: clients owe it, the Report and cash do not change', async ({ page, context }) => {
  const errors = await openApp(page);
  // No demo sales: every number of today starts at 0.
  await tab(page, 'More');
  await page.getByRole('button', { name: /Clear demo sales/ }).click();
  await page.getByRole('button', { name: 'Clear demo data' }).click();
  await page.getByRole('button', { name: 'Yes, delete it' }).click();
  await expect(page.getByRole('button', { name: 'Yes, delete it' })).toHaveCount(0);

  await context.setOffline(true); // works with no internet
  await tab(page, 'Credit');
  await page.getByRole('button', { name: /Write in old debts/ }).click();
  const sheet = page.locator('.sheet');
  const save = sheet.getByRole('button', { name: /Save old debt/ });
  await expect(save).toBeDisabled();
  await sheet.getByLabel('Client name').fill('Faadumo ');
  await sheet.getByLabel('Phone').fill('0700 111222');
  await sheet.getByLabel(/still demand/).fill('45000');
  await save.click();
  await expect(sheet).toContainText('Written now: 1');

  // The form is ready for the next line of the book.
  await expect(sheet.getByLabel('Client name')).toBeFocused();
  await expect(sheet.getByLabel('Client name')).toHaveValue('');
  await sheet.getByLabel('Client name').fill('Cabdi');
  await sheet.getByLabel(/still demand/).fill('12000');
  await save.click();
  await expect(sheet).toContainText('Written now: 2');
  await expect(sheet).toContainText('57,000');

  // The same name again is stopped: tap the client, and it says what is there.
  await sheet.getByLabel('Client name').fill('faadumo');
  await sheet.getByLabel(/still demand/).fill('5000');
  await expect(sheet).toContainText('You already have a client called Faadumo');
  await expect(save).toBeDisabled();
  await sheet.locator('.client-row', { hasText: 'Faadumo' }).click();
  await expect(sheet).toContainText(/already wrote an old debt of .*45,000/);
  await save.click();
  await expect(sheet).toContainText('Written now: 3');
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.stock-row', { hasText: 'Cabdi' })).toContainText('12,000');
  const row = page.locator('.stock-row', { hasText: 'Faadumo' });
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('50,000');

  // Written too high: fixed on the client's page.
  await row.click();
  await expect(page.locator('.history-entry').first()).toContainText('Old debt from the paper book');
  await page.locator('.old-debt-row').getByRole('button', { name: /Change/ }).click();
  await sheet.getByRole('textbox', { name: 'Old debt' }).fill('30000');
  await sheet.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(sheet.locator('.change-box').first()).toContainText('30,000');
  await expect(page.locator('.history-entry').first()).toContainText('Old debt corrected');
  await expect(page.locator('.history-entry').first()).toContainText('20,000');
  await sheet.getByRole('button', { name: 'Close' }).click();

  // She pays 10,000 back: that is all the money that came in today, and
  // nothing was sold (also not on credit).
  await row.click();
  await page.getByPlaceholder('Amount paid').fill('10000');
  await page.getByRole('button', { name: /Save payment/ }).click();
  await expect(sheet.locator('.change-box').first()).toContainText('20,000');
  await sheet.getByRole('button', { name: 'Close' }).click();
  await tab(page, 'Report');
  await expect(page.locator('.kpi', { hasText: 'Money in' }).locator('strong')).toHaveText(/^UGX\s10,000$/);
  await expect(page.locator('.kpi.credit strong')).toHaveText(/^UGX\s0$/);
  await expect(page.locator('.kpi.profit strong')).toHaveText(/^UGX\s0$/);
  await page.getByRole('button', { name: /Today's summary/ }).click();
  await expect(sheet).toContainText(/total salesUGX\s0/);
  await expect(sheet).toContainText(/Sold on creditUGX\s0/);
  await expect(sheet).toContainText(/credit paid back in cashUGX\s10,000/);
  expect(errors).toEqual([]);
});

test('an old debt is added on the page of a client who has none, and taken away with 0', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Credit');
  await page.getByRole('button', { name: '+ New client' }).click();
  await page.getByLabel('Name').fill('Test Deeqa');
  await page.getByRole('button', { name: 'Save client' }).click();
  await page.getByRole('button', { name: 'All clients' }).click();
  await page.locator('.stock-row', { hasText: 'Test Deeqa' }).click();
  const sheet = page.locator('.sheet');
  await sheet.getByRole('button', { name: /Add an old debt/ }).click();
  await sheet.getByRole('textbox', { name: 'Old debt' }).fill('8000');
  await sheet.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(sheet.locator('.change-box').first()).toContainText('8,000');
  await sheet.locator('.old-debt-row').getByRole('button', { name: /Change/ }).click();
  await sheet.getByRole('textbox', { name: 'Old debt' }).fill('0');
  await sheet.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(sheet.locator('.change-box').first()).toContainText('Clear');
});

test('a cashier does not write in old debts', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Credit');
  await expect(page.getByRole('button', { name: /Write in old debts/ })).toBeVisible();
  await tab(page, 'More');
  await page.getByRole('button', { name: /Staff/ }).click();
  await page.getByPlaceholder('Name', { exact: true }).fill('Test Amina');
  await page.getByPlaceholder('PIN', { exact: true }).fill('4321');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: /Switch user/ }).click();
  await page.locator('.client-row', { hasText: 'Test Amina' }).click();
  await page.locator('.pin-input').fill('4321');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await tab(page, 'Credit');
  await expect(page.locator('.stock-row').first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Write in old debts/ })).toHaveCount(0);
  await page.locator('.stock-row').first().click();
  await expect(page.locator('.sheet')).toContainText('History');
  await expect(page.locator('.old-debt-row')).toHaveCount(0);
});

test('a dollar shop with a paper book in Somaliland shillings', async ({ page }) => {
  await openApp(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: /Money and payments/ }).click();
  await page.locator('.pick-row').first().click();
  await page.locator('.country-list button', { hasText: 'Somaliland' }).click();
  await page.locator('.rate-row input').first().fill('3700');
  await page.locator('.rate-row input').last().fill('8500');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.money-summary')).toContainText('US dollar');

  await tab(page, 'Credit');
  await page.getByRole('button', { name: /Write in old debts/ }).click();
  const sheet = page.locator('.sheet');
  await sheet.getByLabel('Client name').fill('Test Hodan');
  await sheet.locator('.segmented.cur button').nth(1).click();
  await sheet.getByLabel(/still demand/).fill('85000');
  await sheet.getByRole('button', { name: /Save old debt · \$10\.00/ }).click();
  await expect(sheet).toContainText('Written now: 1');
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.stock-row', { hasText: 'Test Hodan' })).toContainText('$10.00');
});
