import { expect, test } from '@playwright/test';
import { openApp, tab } from './helpers';

// Long lists are drawn a part at a time (GrowingList): nobody may be missing.
test('a long list of clients: the last one is reached by scrolling, and found by searching', async ({ page }) => {
  const errors = await openApp(page);
  await tab(page, 'Credit');
  await page.locator('.old-debts-button').click();
  for (let i = 1; i <= 90; i++) {
    await page.getByLabel(/Client name/).fill(`Zz ${String(i).padStart(3, '0')}`);
    await page.getByLabel(/How much do you still demand/).fill('100');
    await page.getByRole('button', { name: /Save old debt/ }).click();
    await expect(page.getByText(`Written now: ${i}`)).toBeVisible();
  }
  await page.locator('.sheet').getByRole('button', { name: 'Close' }).click();

  const rows = page.locator('.stock-row');
  await tab(page, 'Sell');
  await tab(page, 'Credit');
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeLessThan(90); // only the first part
  await expect(async () => {
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await expect(rows.filter({ hasText: 'Zz 090' })).toBeVisible({ timeout: 200 });
  }).toPass();
  await tab(page, 'Sell');
  await tab(page, 'Credit');
  await page.locator('input[type=search]').fill('zz 090');
  await expect(rows).toHaveCount(1);
  expect(errors).toEqual([]);
});
