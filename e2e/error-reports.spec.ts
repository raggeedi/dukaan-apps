import { expect, test, type Page } from '@playwright/test';
import { openApp } from './helpers';

const ONLINE = 'http://localhost:4174';

test('an error on an offline phone waits on the phone', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => setTimeout(() => { throw new Error('Test crash offline'); }));
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('dukaan.errorReports') ?? ''))
    .toContain('Test crash offline');
});

// Answers the app's Supabase calls, and keeps every error report it sends.
async function fakeSupabase(page: Page, reports: Record<string, unknown>[], errorsForAdmin: unknown[] = []) {
  await page.route('**/fake-supabase/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/rpc/report_app_error')) {
      reports.push(route.request().postDataJSON());
      return route.fulfill({ status: 204, body: '' });
    }
    if (url.includes('/rpc/admin_app_errors')) return route.fulfill({ json: errorsForAdmin });
    if (url.includes('/rpc/admin_shops')) return route.fulfill({ json: [] });
    return route.fulfill({ status: 401, json: { message: 'not logged in' } });
  });
  await page.route('**/fake-powersync/**', (route) => route.fulfill({ status: 401, body: '' }));
}

test('an error on a phone with internet is sent to Supabase, once with a count', async ({ page }) => {
  const reports: Record<string, unknown>[] = [];
  await fakeSupabase(page, reports);
  await page.goto(ONLINE);
  await expect(page.locator('#root')).not.toBeEmpty();
  await page.evaluate(() => {
    setTimeout(() => { throw new TypeError('Test crash online'); });
  });
  await expect.poll(() => reports.length).toBe(1);
  expect(reports[0]).toMatchObject({ p_kind: 'error', p_message: 'TypeError: Test crash online', p_times: 1 });
  expect(String(reports[0].p_app_version)).not.toBe('');
  // Sent, so nothing waits on the phone.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('dukaan.errorReports'))).toBe('[]');
});

test('reports made with no internet go up when the internet comes back', async ({ page, context }) => {
  const reports: Record<string, unknown>[] = [];
  await fakeSupabase(page, reports);
  await page.goto(ONLINE);
  await expect(page.locator('#root')).not.toBeEmpty();
  await context.setOffline(true);
  await page.evaluate(() => {
    for (let i = 0; i < 3; i++) setTimeout(() => { throw new Error('Test crash while offline'); });
  });
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('dukaan.errorReports') ?? ''))
    .toContain('"times":3');
  expect(reports).toEqual([]);
  await context.setOffline(false);
  await expect.poll(() => reports.length).toBe(1);
  expect(reports[0]).toMatchObject({ p_message: 'Test crash while offline', p_times: 3 });
});

test('the admin page lists problems from phones', async ({ page }) => {
  const now = new Date().toISOString();
  await fakeSupabase(page, [], [
    { id: '1', created_at: now, happened_at: now, shop_id: 's', shop_name: 'Hodan Shop', kind: 'crash', message: 'TypeError: x is undefined', stack: 'at SellScreen', app_version: '20 Dec 10:00', page: '/', user_agent: 'Android', times: 2 },
    { id: '2', created_at: now, happened_at: now, shop_id: null, shop_name: null, kind: 'crash', message: 'TypeError: x is undefined', stack: 'at SellScreen', app_version: '20 Dec 10:00', page: '/', user_agent: 'Android', times: 1 },
  ]);
  await page.addInitScript(() => localStorage.setItem('dukaan.isAdmin', '1'));
  await page.goto(`${ONLINE}/#admin`);
  await page.getByRole('button', { name: /Problems from phones · 3/ }).click();
  const row = page.locator('.app-error', { hasText: 'TypeError: x is undefined' });
  await expect(row).toContainText('3 times');
  await expect(row).toContainText('Hodan Shop');
  await row.click();
  await expect(row).toContainText('at SellScreen');
  await page.screenshot({ path: 'test-results/admin-problems.png' });
});
