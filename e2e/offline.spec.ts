import { expect, test } from '@playwright/test';
import { openApp, product } from './helpers';

// The app must open and sell with no internet: the service worker keeps a
// copy of the app on the phone, and the data is in the phone's own database.
test('opens and sells with no internet', async ({ page, context }) => {
  await openApp(page);
  // Wait until the service worker has saved the app for offline use.
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
    }
    return reg.active?.state;
  });

  await context.setOffline(true);
  await page.reload();
  await expect(product(page, 'Bread')).toBeVisible({ timeout: 30_000 });

  await product(page, 'Bread').click();
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: /Confirm payment/ }).click();
  await expect(page.getByText(/saved/)).toBeVisible();
  await expect(product(page, 'Bread')).toContainText('Only 2 left');
  await context.setOffline(false);
});
