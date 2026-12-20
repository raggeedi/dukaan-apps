import { expect, test } from '@playwright/test';
import { openApp, tab } from './helpers';

// Every tab opens without crashing, in English and in Somali.
for (const lang of ['English', 'Soomaali'] as const) {
  test(`every tab opens (${lang})`, async ({ page }) => {
    const errors = await openApp(page);
    if (lang === 'Soomaali') {
      await tab(page, 'More');
      await page.getByRole('button', { name: 'Soomaali' }).first().click();
      await expect(page.locator('nav')).toContainText('Iib');
    }
    for (const i of [1, 2, 3, 4, 0]) {
      await page.locator('nav button').nth(i).click();
      await expect(page.locator('.crash')).toHaveCount(0);
      await expect(page.locator('#root')).not.toBeEmpty();
    }
    // The Today's summary and a client's page also open.
    await page.locator('nav button').nth(3).click();
    await page.locator('nav button').nth(1).click();
    await page.locator('.stock-row').first().click();
    await expect(page.locator('.sheet')).toBeVisible();
    await expect(page.locator('.crash')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
