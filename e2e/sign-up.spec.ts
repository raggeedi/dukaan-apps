import { expect, test, type Page, type Route } from '@playwright/test';

// Creating an account with an email that already has one. The tests answer the
// online calls themselves, the way Supabase does when emails must be confirmed:
// it never says that the email is taken, and it changes nothing.
const ONLINE = 'http://localhost:4174';
const EMAIL = 'owner@example.com';
const user = (more: object) => ({ id: '22222222-2222-4222-8222-222222222222', aud: 'authenticated', email: EMAIL, app_metadata: {}, user_metadata: {}, ...more });

async function signUp(page: Page, answer: object, more: (route: Route) => Promise<boolean> = async () => false) {
  await page.route('**/fake-supabase/**', async (route) => {
    if (await more(route)) return;
    const url = route.request().url();
    if (url.includes('/auth/v1/signup')) return route.fulfill({ json: answer });
    if (url.includes('/auth/v1/token')) return route.fulfill({ status: 400, json: { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' } });
    if (url.includes('/auth/v1/recover')) return route.fulfill({ json: {} });
    return route.fulfill({ json: [] });
  });
  await page.goto(ONLINE);
  await page.getByPlaceholder('Shop name').fill('Test shop', { timeout: 30_000 });
  await page.getByPlaceholder('Your phone (WhatsApp)').fill('0759220311');
  await page.getByPlaceholder('Email').fill(EMAIL);
  await page.getByPlaceholder('Password (6 or more letters)').fill('another-one');
  await page.getByRole('button', { name: 'Create account' }).click();
}

test('an email that already has an account: says so, and offers log in and a new password', async ({ page }) => {
  await signUp(page, user({ identities: [], created_at: '2026-12-24T06:50:00Z', confirmation_sent_at: '2026-12-24T06:50:00Z' }));
  await expect(page.getByText('This email already has an account. Log in with the password you chose before')).toBeVisible();
  await expect(page.getByText('Account made')).toHaveCount(0);
  await expect(page.getByPlaceholder('Email')).toHaveValue(EMAIL);
  await expect(page.getByPlaceholder('Password (6 or more letters)')).toHaveValue('');
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(page.getByText('We sent you an email.')).toBeVisible();
});

test('an email used before but never confirmed: the first password is still the one', async ({ page }) => {
  await signUp(page, user({ identities: [{ id: '1' }], created_at: '2026-12-20T06:50:00Z', confirmation_sent_at: '2026-12-24T06:50:00Z' }));
  await expect(page.getByText('This email was used before, but not confirmed.')).toBeVisible();
});

test('a new email: account made', async ({ page }) => {
  await signUp(page, user({ identities: [{ id: '1' }], created_at: '2026-12-24T06:50:00Z', confirmation_sent_at: '2026-12-24T06:50:02Z' }));
  await expect(page.getByText('Account made. Open the email we sent you')).toBeVisible();
});

test('a new shop starts with WhatsApp receipts on', async ({ page }) => {
  const made: Record<string, string>[] = [];
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const me = user({ identities: [{ id: '1' }], created_at: '2026-12-24T06:50:00Z' });
  const access_token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: me.id, exp, role: 'authenticated' })}.x`;
  await page.route('**/fake-powersync/**', (route) => route.fulfill({ status: 401, body: '' }));
  await signUp(page, { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: me }, async (route) => {
    const url = route.request().url();
    if (url.includes('/rest/v1/shops') && route.request().method() === 'POST') {
      made.push(route.request().postDataJSON());
      await route.fulfill({ status: 201, body: '' });
    } else if (url.includes('join_shop_by_invite')) await route.fulfill({ json: null });
    else if (url.includes('/auth/v1/user')) await route.fulfill({ json: me });
    else if (url.includes('/rest/v1/shop_members') && !made.length) await route.fulfill({ json: [] });
    else if (url.includes('/rest/v1/shop_members')) await route.fulfill({ json: [{ shop_id: (made[0] as { id: string }).id, role: 'owner' }] });
    else return false;
    return true;
  });
  await expect.poll(() => made.length).toBe(1);
  expect(JSON.parse(made[0].receipt)).toMatchObject({ on: true, printer: false });
});

test("a shop typed at sign-up is not made for another person's login on the same phone", async ({ page }) => {
  let made = 0;
  const worker = { ...user({ created_at: '2026-12-01T06:50:00Z' }), id: '33333333-3333-4333-8333-333333333333', email: 'worker@example.com' };
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const access_token = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: worker.id, exp, role: 'authenticated' })}.x`;
  // The owner makes an account here and must still open the email.
  await signUp(page, user({ identities: [{ id: '1' }], created_at: '2026-12-24T06:50:00Z', confirmation_sent_at: '2026-12-24T06:50:02Z' }), async (route) => {
    const url = route.request().url();
    if (url.includes('/auth/v1/token')) await route.fulfill({ json: { access_token, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: worker } });
    else if (url.includes('join_shop_by_invite')) await route.fulfill({ json: null });
    else if (url.includes('/rest/v1/shops') && route.request().method() === 'POST') {
      made++;
      await route.fulfill({ status: 201, body: '' });
    } else return false;
    return true;
  });
  await expect(page.getByText('Account made.')).toBeVisible();
  // Then a worker who is not in Staff yet logs in on the same phone.
  await page.getByPlaceholder('Email').fill(worker.email);
  await page.getByPlaceholder(/Password/).fill('secret123');
  await page.getByRole('button', { name: 'Log in', exact: true }).last().click();
  await expect(page.getByText('This login is not in a shop yet.')).toBeVisible();
  expect(made).toBe(0);
});
