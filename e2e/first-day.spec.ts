import { expect, test, type Page } from '@playwright/test';
import { cashGiven, openApp, product, tab } from './helpers';

// What a new owner runs into on the first day.

async function toCheckout(page: Page, name: string) {
  await product(page, name).click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
}

test('a new client typed but not saved: the sale does not go to the client tapped before', async ({ page }) => {
  await openApp(page);
  await toCheckout(page, 'Cooking oil 1L');
  await page.getByRole('button', { name: /Client$/ }).click();
  await page.locator('.client-row', { hasText: 'Sarah Nakato' }).click();
  await page.getByRole('button', { name: '+ Add new client' }).click();
  await page.getByPlaceholder('Client name').fill('Test Halima');
  await page.getByRole('button', { name: 'Exact' }).click();

  const confirm = page.locator('.sheet .primary-button').last();
  await expect(confirm).toBeDisabled();
  await expect(page.getByText('Save the new client first (above).')).toBeVisible();

  // Cancel: Sarah is chosen again, and on the screen.
  await page.locator('.client-picker').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.client-row.selected')).toContainText('Sarah Nakato');
  await expect(confirm).toBeEnabled();

  await page.getByRole('button', { name: '+ Add new client' }).click();
  await page.getByRole('button', { name: 'Save client' }).click();
  await expect(page.locator('.client-row.selected')).toContainText('Test Halima');
  await expect(confirm).toBeEnabled();
});

test('on a computer the cash is typed on the keyboard', async ({ page }) => {
  await openApp(page);
  await toCheckout(page, 'Cooking oil 1L'); // 9,000
  const cash = cashGiven(page);
  await page.getByRole('button', { name: '5,000', exact: true }).click();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
  await page.keyboard.type('10000', { delay: 90 }); // without clicking the box
  await page.keyboard.press('Enter'); // does not press 5,000 again
  await expect(cash).toHaveValue('10,000');
  await expect(page.locator('.pay-result')).toContainText('1,000');
  await page.keyboard.press('Backspace');
  await expect(cash).toHaveValue('1,000');

  // A barcode scanned here is not cash.
  await page.waitForTimeout(100);
  await page.keyboard.type('6001234567890');
  await page.keyboard.press('Enter');
  await expect(cash).toHaveValue('1,000');

  // Typing a client's phone in the search box stays there.
  await page.getByRole('button', { name: /Client$/ }).click();
  await page.getByPlaceholder('Search name or phone').pressSequentially('0759', { delay: 90 });
  await expect(cash).toHaveValue('1,000');
});

test('every tab opens at its top', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Stock');
  await expect(page.locator('.stock-row').first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 1e6));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  await tab(page, 'Credit');
  await expect(page.locator('.stock-row').first()).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('joining two clients on a small phone in Somali shows the whole amount', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openApp(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: 'Soomaali' }).click();
  await page.locator('nav button').nth(1).click();
  await page.locator('.stock-row', { hasText: 'Sarah Nakato' }).click();
  await page.locator('.edit-pill').first().click();
  await page.getByRole('button', { name: /🔗/ }).click();
  await page.locator('.client-row').first().click();
  const box = (await page.locator('.change-box').last().boundingBox())!;
  const words = (await page.locator('.change-box').last().locator('strong').boundingBox())!;
  expect(words.x + words.width).toBeLessThanOrEqual(box.x + box.width);
});

test('the day summary has each picture beside its name', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Report');
  await page.getByRole('button', { name: /Today's summary/ }).click();
  const row = page.locator('.sheet .history-row', { has: page.locator('.inline-photo') }).first();
  const picture = (await row.locator('.inline-photo').boundingBox())!;
  const line = (await row.boundingBox())!;
  // On one line the picture is in the middle of the row.
  expect(Math.abs(picture.y + picture.height / 2 - (line.y + line.height / 2))).toBeLessThan(6);
});

test('a name typed in the phone box is not taken as a phone', async ({ page }) => {
  await openApp(page);
  await tab(page, 'Credit');
  await page.getByRole('button', { name: '+ New client' }).click();
  const phone = page.locator('.sheet input[inputmode="tel"]');
  await phone.pressSequentially('Amina');
  await expect(phone).toHaveValue('');
  await phone.pressSequentially('+252 63-444 1234');
  await expect(phone).toHaveValue('+252 63-444 1234');
});
