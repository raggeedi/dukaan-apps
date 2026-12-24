import { expect, test, type Page } from '@playwright/test';
import { openApp, product, tab } from './helpers';

// Types like a phone's own keyboard: one key at a time, whatever key it has.
async function keys(page: Page, text: string) {
  for (const key of text) {
    if (key === '⌫') await page.keyboard.press('Backspace');
    else await page.keyboard.insertText(key);
  }
}

test('a comma on the number keyboard is a dot, and Arabic digits can be typed', async ({ page }) => {
  const errors = await openApp(page);
  // Weight: 2,5 kg was 25 kg.
  await product(page, 'Beans').click();
  const kg = page.locator('.big-box input').first();
  const type = async (text: string) => {
    await kg.fill('');
    await kg.focus();
    await keys(page, text);
  };
  for (const [text, value] of [
    ['2,5', '2.5'],
    ['0,75', '0.75'],
    [',5', '.5'],
    ['1,250', '1250'], // thousands, as the app writes them
    ['1,250,000', '1250000'],
    ['2,5⌫25', '2.25'],
    ['2.5', '2.5'],
    ['٢٫٥', '2.5'],
    ['٢٥', '25'],
    ['۲۵', '25'],
  ]) {
    await type(text);
    await expect(kg, text).toHaveValue(value);
  }
  // The money follows the weight.
  await type('2,5');
  await expect(page.locator('.big-box input').last()).toHaveValue('10000');
  // The buyer's money, in a shilling shop: a comma is only for thousands.
  const money = page.locator('.big-box input').last();
  await money.fill('');
  await money.focus();
  await keys(page, '٥,٠٠٠');
  await expect(money).toHaveValue('5000');
  await page.locator('.sheet').getByRole('button', { name: 'Cancel' }).click();

  // A dollar shop: a price of 6,50 was $650.
  await tab(page, 'More');
  await page.getByRole('button', { name: /Money and payments/ }).click();
  await page.locator('.pick-row').nth(1).click();
  await page.locator('.radio-list button', { hasText: 'US dollar' }).click();
  await page.getByRole('button', { name: 'Keep the same numbers' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  // Until it is saved the shop still has shillings, which have no cents.
  await expect(page.locator('.money-summary')).toContainText('US dollar');
  await tab(page, 'Stock');
  await page.locator('.add-product-bar').click();
  const price = page.getByLabel(/^Selling price/);
  await price.focus();
  await keys(page, '6,50');
  await expect(price).toHaveValue('6.50');
  await price.fill('');
  await keys(page, '1,250.75');
  await expect(price).toHaveValue('1250.75');
  expect(errors).toEqual([]);
});

test.describe('a phone set to French', () => {
  test.use({ locale: 'fr-FR' });
  test('its comma still works', async ({ page }) => {
    await openApp(page);
    await product(page, 'Beans').click();
    const kg = page.locator('.big-box input').first();
    await kg.focus();
    await keys(page, '2,5');
    await expect(kg).toHaveValue('2.5');
  });
});
