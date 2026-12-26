import { expect, test, type Page } from '@playwright/test';

// A shop logged in online, and what it sees when its month ends. The tests
// answer the online calls themselves (see playwright.config.ts).
const ONLINE = 'http://localhost:4174';
const SHOP = '11111111-1111-1111-1111-111111111111';
const USER = { id: '22222222-2222-4222-8222-222222222222', aud: 'authenticated', email: 'owner@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
const DAY = 24 * 60 * 60 * 1000;

async function shopPhone(page: Page, daysLeft: number, clockOff = 0, role: string | null = 'owner') {
  const access = { clockOff, role, approved_at: '2026-01-01T00:00:00Z', paid_until: new Date(Date.now() + daysLeft * DAY).toISOString(), last_paid_at: null, rejected: false, is_admin: false };
  await page.route('**/fake-powersync/**', (route) => route.fulfill({ status: 401, body: '' }));
  await page.route('**/fake-supabase/**', (route) => {
    const url = route.request().url();
    if (url.includes('my_shop_access')) return route.fulfill({ json: { ...access, now: new Date(Date.now() + access.clockOff).toISOString() } });
    if (url.includes('/shop_members')) return route.fulfill({ json: access.role ? [{ shop_id: SHOP, role: access.role }] : [] });
    if (url.includes('/auth/v1/user')) return route.fulfill({ json: USER });
    return route.fulfill({ json: [] });
  });
  await page.addInitScript(
    ({ shop, user }) => {
      const part = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
      const exp = Math.floor(Date.now() / 1000) + 3600;
      const access_token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user.id, exp, role: 'authenticated' })}.x`;
      if (sessionStorage.getItem('phone-ready')) return; // only the first time
      sessionStorage.setItem('phone-ready', '1');
      localStorage.setItem('sb-localhost-auth-token', JSON.stringify({ access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user }));
      localStorage.setItem('dukaan.shopId', shop);
      localStorage.setItem('dukaan.role', 'owner');
      localStorage.setItem('dukaan.userId', user.id);
    },
    { shop: SHOP, user: USER },
  );
  await page.goto(ONLINE);
  return access;
}

test('the month ended: the shop is locked, and opens again once it is paid', async ({ page }) => {
  const access = await shopPhone(page, -1);
  await expect(page.getByText('Your month has ended')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('nav')).toHaveCount(0);

  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByText('Not switched on yet. Send us a WhatsApp message.')).toBeVisible();

  access.paid_until = new Date(Date.now() + 30 * DAY).toISOString();
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByPlaceholder('Name or barcode')).toBeVisible();
});

test('the last days of the month show how to pay, and the shop still sells', async ({ page }) => {
  await shopPhone(page, 2.5);
  await expect(page.locator('.renew-reminder')).toContainText('Free month: 3 days left', { timeout: 30_000 });
  await page.locator('.renew-reminder').click();
  await expect(page.getByText('How to renew')).toBeVisible();
  await expect(page.locator('nav')).toBeVisible();
});

test('a phone with the wrong date is told, until it is right', async ({ page }) => {
  const access = await shopPhone(page, 20, 2 * DAY);
  const note = page.getByText('The date or time on this phone is wrong');
  await expect(note).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: 'test-results/wrong-clock.png' });
  // The owner goes to the phone's settings, fixes the date and comes back.
  access.clockOff = 0;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(note).toHaveCount(0);
});

test('logging out with no internet ends the login on this phone, and only on this phone', async ({ page }) => {
  await shopPhone(page, 20);
  const asked: string[] = [];
  await page.route('**/fake-supabase/auth/v1/logout**', (route) => {
    asked.push(new URL(route.request().url()).search);
    return route.abort('internetdisconnected');
  });
  page.on('dialog', (dialog) => void dialog.accept());
  await page.locator('nav').getByRole('button', { name: 'More' }).click();
  const login = () => page.evaluate(() => localStorage.getItem('sb-localhost-auth-token'));
  expect(await login()).not.toBeNull();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByPlaceholder('Shop name')).toBeVisible({ timeout: 30_000 });
  expect(await login()).toBeNull();
  expect(asked[0]).toBe('?scope=local');
});

test('a worker who is removed while the app is open is told', async ({ page }) => {
  const access = await shopPhone(page, 20, 0, 'cashier');
  await expect(page.locator('nav')).toBeVisible({ timeout: 30_000 });
  access.role = null;
  // (More than once: the app may not be listening yet when the first one comes.)
  await expect(async () => {
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByText('The shop owner removed this login from the shop.')).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
});

test('a shop approved while the app is open starts going online when the app comes back', async ({ page }) => {
  const access = await shopPhone(page, 20);
  const approved = access.approved_at;
  (access as { approved_at: string | null }).approved_at = null;
  await page.reload();
  await expect(page.getByText('Waiting for approval')).toBeVisible({ timeout: 30_000 });
  let syncs = 0;
  await page.context().route('**/fake-powersync/**', (route) => {
    syncs++;
    return route.fulfill({ status: 401, body: '' });
  });
  await page.unroute('**/fake-powersync/**');
  access.approved_at = approved;
  // Back from WhatsApp: a phone tells the app both of these, once.
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
  });
  await expect(page.locator('nav')).toBeVisible();
  await expect.poll(() => syncs).toBeGreaterThan(0);
});

test("another person's email link opened on the owner's phone: nothing is deleted, the owner logs in again", async ({ page }) => {
  await shopPhone(page, 20);
  await expect(page.locator('nav')).toBeVisible({ timeout: 30_000 });
  await page.locator('nav').getByRole('button', { name: 'More' }).click();
  await expect(page.getByText('owner@example.com')).toBeVisible();
  // The link logs a worker in, in the same browser.
  await page.evaluate(() => {
    const key = 'sb-localhost-auth-token';
    const session = JSON.parse(localStorage.getItem(key)!);
    session.user = { ...session.user, id: '33333333-3333-4333-8333-333333333333', email: 'worker@example.com' };
    localStorage.setItem(key, JSON.stringify(session));
  });
  await page.route('**/shop_members**', (route) => route.fulfill({ json: route.request().url().includes('3333') ? [] : [{ shop_id: SHOP, role: 'owner' }] }));
  await page.reload();
  await page.locator('nav').getByRole('button', { name: 'More' }).click({ timeout: 30_000 });
  await expect(page.getByText('owner@example.com')).toBeVisible();
  await expect(page.getByText('worker@example.com')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Log in again' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('dukaan.shopId'))).toBe(SHOP);
});
