import { expect, test, type Page } from '@playwright/test';

// Creating an account with an email that already has one. The tests answer the
// online calls themselves, the way Supabase does when emails must be confirmed:
// it never says that the email is taken, and it changes nothing.
const ONLINE = 'http://localhost:4174';
const EMAIL = 'owner@example.com';
const user = (more: object) => ({ id: '22222222-2222-4222-8222-222222222222', aud: 'authenticated', email: EMAIL, app_metadata: {}, user_metadata: {}, ...more });

async function signUp(page: Page, answer: object) {
  await page.route('**/fake-supabase/**', (route) => {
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
