import { appendFile, cp, mkdtemp, readdir, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

// A new version of the app comes out while someone is typing. This test has
// its own copy of the app, so it can change the copy like a new version does.
test('a new version waits until the product form is closed', async ({ page }) => {
  const dir = await mkdtemp(join(tmpdir(), 'app-'));
  await cp('dist-e2e', dir, { recursive: true });
  const port = 4300 + test.info().workerIndex;
  const server = spawn('node', ['e2e/static-server.mjs', dir, String(port)]);
  try {
    await new Promise((ready) => server.stdout.once('data', ready));
    await page.clock.install();
    await page.goto(`http://localhost:${port}`);
    await expect(page.locator('.product-card').first()).toBeVisible({ timeout: 30_000 });
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => void ((window as { old?: boolean }).old = true)));
    const isOld = () => page.evaluate(() => (window as { old?: boolean }).old === true);

    await page.locator('nav').getByRole('button', { name: 'Stock' }).click();
    await page.getByRole('button', { name: /Add product|New product/ }).first().click();
    await expect(page.locator('.sheet-backdrop')).toBeVisible();

    await appendFile(join(dir, 'sw.js'), '\n// newer');
    await page.evaluate(async () => {
      const changed = new Promise((done) => navigator.serviceWorker.addEventListener('controllerchange', done));
      await (await navigator.serviceWorker.ready).update();
      await changed;
    });
    await page.waitForTimeout(1500);
    await page.clock.runFor(120_000);
    await page.waitForTimeout(500);
    expect(await isOld()).toBe(true);
    await expect(page.locator('.sheet-backdrop')).toBeVisible();

    // The scanner of the old version still opens, though its files are gone.
    await rm(join(dir, 'assets', (await readdir(join(dir, 'assets'))).find((f) => f.startsWith('BarcodeScanner'))!));
    await page.evaluate(async () => {
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const file of await cache.keys()) if (file.url.includes('BarcodeScanner')) await cache.delete(file);
      }
    });
    await page.locator('.sheet').getByRole('button', { name: /Scan/ }).first().click();
    await expect(page.locator('.scanner-frame')).toBeVisible();
    await page.locator('.scanner').getByRole('button', { name: 'Close' }).click();

    // Closed, and nobody touches the phone: now it reloads.
    await page.locator('.sheet-header .link-button').first().click();
    await expect(page.locator('.sheet-backdrop')).toHaveCount(0);
    const loaded = page.waitForEvent('load');
    await page.clock.runFor(40_000);
    await loaded;
    await expect(page.locator('.product-card, .stock-row, nav').first()).toBeVisible({ timeout: 30_000 });
    expect(await isOld()).toBe(false);
  } finally {
    server.kill();
    await rm(dir, { recursive: true, force: true });
  }
});
