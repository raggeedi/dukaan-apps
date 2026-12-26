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

test('the internet drops while the new shop is made: said in plain words, and the next try makes it', async ({ page }) => {
  const me = user({ identities: [{ id: '1' }], created_at: '2026-12-24T06:50:00Z' });
  let tries = 0;
  let shop = '';
  await page.route('**/fake-powersync/**', (route) => route.fulfill({ status: 401, body: '' }));
  await signUp(page, loginOf(me), async (route) => {
    const url = route.request().url();
    if (url.includes('/rest/v1/shops') && route.request().method() === 'POST') {
      if (++tries === 1) await route.abort('internetdisconnected');
      else {
        shop = route.request().postDataJSON().id;
        await route.fulfill({ status: 201, body: '' });
      }
    } else if (url.includes('/auth/v1/user')) await route.fulfill({ json: me });
    else if (url.includes('join_shop_by_invite')) await route.fulfill({ json: null });
    else if (url.includes('my_shop_access')) await route.fulfill({ json: access(false) });
    else if (url.includes('/rest/v1/shop_members')) await route.fulfill({ json: shop ? [{ shop_id: shop, role: 'owner' }] : [] });
    else return false;
    return true;
  });
  await expect(page.getByText('No internet. Try again when you are online.')).toBeVisible();
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Waiting for approval')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'Test shop' })).toBeVisible();
  expect(tries).toBe(2);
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
  await expect(page.getByText(`This login is not in a shop yet: ${worker.email}.`)).toBeVisible();
  expect(made).toBe(0);
});

const SHOP = '11111111-1111-4111-8111-111111111111';
const loginOf = (me: { id: string }) => {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return { access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: me.id, exp, role: 'authenticated' })}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: me };
};
const access = (on: boolean) => ({ approved_at: on ? '2026-01-01T00:00:00Z' : null, paid_until: on ? new Date(Date.now() + 20 * 864e5).toISOString() : null, last_paid_at: null, rejected: false, is_admin: false, now: new Date().toISOString() });

test('the owner forgot the PIN: the password sets a new one', async ({ page }) => {
  const me = user({ identities: [{ id: '1' }], created_at: '2026-12-24T06:50:00Z' });
  let shop = '';
  await page.route('**/fake-powersync/**', (route) => route.fulfill({ status: 401, body: '' }));
  await signUp(page, loginOf(me), async (route) => {
    const url = route.request().url();
    if (url.includes('/auth/v1/token') && route.request().postDataJSON().password === 'another-one') await route.fulfill({ json: loginOf(me) });
    else if (url.includes('/auth/v1/user')) await route.fulfill({ json: me });
    else if (url.includes('/rest/v1/shops') && route.request().method() === 'POST') {
      shop = route.request().postDataJSON().id;
      await route.fulfill({ status: 201, body: '' });
    } else if (url.includes('join_shop_by_invite')) await route.fulfill({ json: null });
    else if (url.includes('my_shop_access')) await route.fulfill({ json: access(true) });
    else if (url.includes('/rest/v1/shop_members')) await route.fulfill({ json: shop ? [{ shop_id: shop, role: 'owner' }] : [] });
    else if (url.includes('/rest/v1/staff')) await route.abort('internetdisconnected'); // nothing in Staff gets online
    else return false;
    return true;
  });
  await page.locator('nav').getByRole('button', { name: 'More' }).click({ timeout: 30_000 });
  await page.getByRole('button', { name: /Staff/ }).click();
  // The email typed as the name: she could not log in, so it is not allowed.
  await page.getByPlaceholder('Name', { exact: true }).fill('amina@example.com');
  await page.getByPlaceholder('PIN', { exact: true }).fill('4321');
  await expect(page.getByText('This is an email. Type the worker’s name in the first box')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add', exact: true })).toBeDisabled();
  await page.getByPlaceholder('Name', { exact: true }).fill('Test Amina');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('.history-row', { hasText: 'Test Amina' })).toContainText('No email: can’t log in on their own phone.');
  await page.locator('.history-row', { hasText: 'Test Amina' }).getByRole('button', { name: 'Email' }).click();
  await page.getByPlaceholder('Email for Test Amina').fill('amina@example.com');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  // Nothing gets online in this test: Staff says that she can't log in yet.
  await expect(page.locator('.history-row', { hasText: 'Test Amina' })).toContainText('Not online yet: this worker can’t log in');
  await page.locator('.history-row', { hasText: 'Owner' }).getByRole('button', { name: /PIN/ }).click();
  await page.getByPlaceholder(/New PIN for/).fill('9876');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  const open = async (name: string) => {
    await page.getByRole('button', { name: /Switch user/ }).click();
    await page.locator('.client-row', { hasText: name }).click();
  };
  await open('Test Amina');
  await expect(page.getByRole('button', { name: 'Forgot the PIN?' })).toHaveCount(0); // only for the owner
  await page.locator('.pin-input').fill('4321');
  await page.getByRole('button', { name: 'Unlock' }).click();

  await open('Owner');
  await page.getByRole('button', { name: 'Forgot the PIN?' }).click();
  const sheet = page.locator('.sheet');
  await sheet.getByPlaceholder(/Password/).fill('wrong-one');
  await sheet.getByPlaceholder(/New PIN/).fill('5555');
  await page.screenshot({ path: 'test-results/forgot-pin.png' });
  await sheet.getByRole('button', { name: 'Save the new PIN' }).click();
  await expect(page.getByText('Wrong password. Try again.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Money and payments/ })).toHaveCount(0);
  await sheet.getByPlaceholder(/Password/).fill('another-one');
  await sheet.getByRole('button', { name: 'Save the new PIN' }).click();
  await expect(page.getByRole('button', { name: /Money and payments/ })).toBeVisible();

  // The new PIN works.
  await open('Test Amina');
  await page.locator('.pin-input').fill('4321');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await open('Owner');
  await page.locator('.pin-input').fill('5555');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByRole('button', { name: /Money and payments/ })).toBeVisible();
});

for (const approved of [false, true]) {
  test(`a worker with a shop of their own (${approved ? 'in use' : 'made by mistake'}) logs in`, async ({ page }) => {
    const me = user({ created_at: '2026-12-24T06:50:00Z' });
    const own = '44444444-4444-4444-8444-444444444444';
    let joined = false;
    await page.route('**/fake-powersync/**', (route) => route.fulfill({ status: 401, body: '' }));
    await page.route('**/fake-supabase/**', async (route) => {
      const url = route.request().url();
      if (url.includes('/auth/v1/token')) return route.fulfill({ json: loginOf(me) });
      if (url.includes('/auth/v1/user')) return route.fulfill({ json: me });
      if (url.includes('join_shop_by_invite')) {
        joined = true;
        return route.fulfill({ json: SHOP });
      }
      if (url.includes('my_shop_access')) return route.fulfill({ json: access(route.request().postDataJSON().p_shop_id === SHOP || approved) });
      if (url.includes('/rest/v1/shop_members')) {
        const all = [{ shop_id: own, role: 'owner' }, ...(joined ? [{ shop_id: SHOP, role: 'cashier' }] : [])];
        return route.fulfill({ json: all.filter((m) => !url.includes('shop_id=eq.') || url.includes(`shop_id=eq.${m.shop_id}`)) });
      }
      return route.fulfill({ json: [] });
    });
    await page.goto(ONLINE);
    await page.getByRole('button', { name: 'Log in', exact: true }).first().click({ timeout: 30_000 });
    await page.getByPlaceholder('Email').fill(EMAIL);
    await page.getByPlaceholder(/Password/).fill('secret123');
    await page.locator('.primary-button', { hasText: 'Log in' }).click();
    await expect(page.locator('nav')).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => [localStorage.getItem('dukaan.shopId'), localStorage.getItem('dukaan.role')])).toEqual(approved ? [own, 'owner'] : [SHOP, 'cashier']);
  });
}

test('a worker who types the PIN at Log in is told to make a login, and can', async ({ page }) => {
  const passwords: string[] = [];
  await page.route('**/fake-supabase/**', async (route) => {
    const url = route.request().url();
    if (url.includes('/auth/v1/signup')) {
      passwords.push(route.request().postDataJSON().password);
      return route.fulfill({ json: user({ identities: [{ id: '1' }], created_at: '2026-12-24T06:50:00Z', confirmation_sent_at: '2026-12-24T06:50:02Z' }) });
    }
    if (url.includes('/auth/v1/token')) return route.fulfill({ status: 400, json: { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' } });
    return route.fulfill({ json: [] });
  });
  await page.goto(ONLINE);
  await page.locator('.locked-note').getByRole('button', { name: 'Log in' }).click({ timeout: 30_000 });
  const password = page.getByPlaceholder(/Password/);
  await page.getByPlaceholder('Email').fill('worker@example.com');
  await password.fill('1234');
  await expect(page.getByText('A PIN does not work here.')).toBeVisible();
  // The button is not silently grey: it says what is missing.
  await page.getByRole('button', { name: 'Make your login' }).click();
  await expect(page.getByText('a new password of 6 or more letters or numbers.')).toBeVisible();
  expect(passwords).toEqual([]);
  // No login made yet: Log in says what to do.
  await password.fill('123456');
  await expect(page.getByText('A PIN does not work here.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByText('Wrong email or password. Worker, first time on your own phone?')).toBeVisible();
  await page.getByRole('button', { name: 'Make your login' }).click();
  await expect(page.getByText('Account made. Open the email we sent you')).toBeVisible();
  expect(passwords).toEqual(['123456']);
});

test('making a shop: the grey button says what is still missing', async ({ page }) => {
  await page.route('**/fake-supabase/**', (route) => route.fulfill({ json: [] }));
  await page.goto(ONLINE);
  const make = page.locator('.settings-card .primary-button');
  await expect(make).toHaveText('Write the shop name', { timeout: 30_000 });
  await expect(make).toBeDisabled();
  await page.getByPlaceholder('Shop name').fill('Test shop');
  await expect(make).toHaveText('Write your phone number');
  await page.getByPlaceholder('Your phone (WhatsApp)').fill('0759220311');
  await expect(make).toHaveText('Write your email');
  await page.getByPlaceholder('Email').fill(EMAIL);
  await expect(make).toHaveText('Choose a password of 6 or more');
  await page.getByPlaceholder('Password (6 or more letters)').fill('another-one');
  await expect(make).toHaveText('Create account');
  await expect(make).toBeEnabled();
});
