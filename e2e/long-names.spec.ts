import { expect, test } from '@playwright/test';
import { openApp, tab } from './helpers';

// One long word in a name made the page wider than a small phone: it slid
// sideways, and the tabs were out of reach.
test('long names and big amounts fit a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const errors = await openApp(page);
  const word = 'WashingPowderExtraLargeFamilyPackBlue';
  const fits = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  };

  await tab(page, 'Stock');
  await page.getByRole('button', { name: '+ New product' }).click();
  await page.locator('.sheet input[placeholder^="e.g."]').first().fill(word);
  await page.getByLabel(/Selling price/).fill('12500000');
  await page.locator('.sheet button[type="submit"]').click();
  await expect(page.locator('.buy-row', { hasText: word })).toBeVisible();
  await fits();

  await tab(page, 'Sell');
  await page.locator('.product-card', { hasText: word }).click();
  await fits();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: /Client/ }).click();
  await page.getByRole('button', { name: '+ Add new client' }).click();
  await page.getByPlaceholder('Client name').fill('Cabdiraxmaan Maxamed Cabdullaahi');
  await page.getByRole('button', { name: 'Save client' }).click();
  await page.getByRole('button', { name: 'Pays nothing now, all on credit' }).click();
  await page.getByRole('button', { name: /Confirm · You demand/ }).click();

  await tab(page, 'Credit');
  const row = page.locator('.stock-row', { hasText: 'Cabdiraxmaan' });
  await expect(row).toContainText('12,500,000');
  // The amount stands beside or below the name, never on top of it.
  const name = (await row.locator('.stock-row-text').boundingBox())!;
  const amount = (await row.locator('.balance').boundingBox())!;
  expect(amount.x >= name.x + name.width || amount.y >= name.y + name.height).toBe(true);
  await row.click();
  await expect(page.locator('.sheet').getByRole('button', { name: 'Close' })).toBeInViewport({ ratio: 1 });
  await fits();
  expect(errors).toEqual([]);
});
