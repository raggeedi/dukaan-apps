import { expect, test, type Page } from '@playwright/test';
import { product, tab } from './helpers';

// A new shop: no demo products, like after signing up.
async function newShop(page: Page, lang = 'en') {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((l) => {
    localStorage.setItem('dukaan.demoCleared', '1');
    localStorage.setItem('dukaan.lang', l);
  }, lang);
  await page.goto('/');
  await expect(page.locator('.start-card')).toBeVisible({ timeout: 30_000 });
  return errors;
}

test('a meat shop types its prices once, then sells by kg and by money', async ({ page }) => {
  const errors = await newShop(page);
  await page.screenshot({ path: 'test-results/meat-1-question.png' });
  await page.getByRole('button', { name: /^Meat/ }).click();
  const save = page.locator('.ready-save button');
  await expect(save).toHaveCount(0); // nothing to save before a price is typed
  await page.getByLabel('Price of Goat without bone').fill('20000');
  // A dot is a thousands dot in shillings: 18.000 was saved as 18.
  await page.getByLabel('Price of Goat liver').pressSequentially('18.000');
  await page.getByLabel('Price of Whole chicken').fill('25000');
  await page.getByLabel('Price of Fish').fill('12000');
  await page.locator('.ready-row', { hasText: 'Fish' }).locator('button').click(); // by the piece here

  // The prices are still there after a look at another tab.
  await tab(page, 'More');
  await tab(page, 'Sell');
  await expect(page.getByLabel('Price of Goat liver')).toHaveValue('18000');
  await page.screenshot({ path: 'test-results/meat-2-prices.png' });
  await expect(save).toHaveText('Save 4 products');
  await save.dblclick(); // a double tap adds them once

  await expect(page.locator('.product-card:not(.add-tile)')).toHaveCount(4);
  await expect(page.locator('.product-card img.product-photo')).toHaveCount(4);
  await expect(product(page, 'Fish')).not.toContainText('/ kg');
  await expect(page.locator('.page-chips')).toContainText('Goat');
  await page.screenshot({ path: 'test-results/meat-3-sell.png' });

  await product(page, 'Goat without bone').click();
  await page.getByLabel('Money').fill('10000');
  await expect(page.locator('.sheet .primary-button')).toHaveText('Add ½ kg · UGX 10,000');
  await page.screenshot({ path: 'test-results/meat-4-money.png' });
  await page.locator('.sheet .primary-button').click();

  // The rest of the meat and milk waits in Stock. Only the price is left to write.
  await tab(page, 'Stock');
  const waiting = page.locator('.screen .ready-row');
  await expect(waiting).toHaveCount(26);
  await expect(waiting.filter({ hasText: 'Goat liver' })).toHaveCount(0); // already sold here
  await page.screenshot({ path: 'test-results/meat-5-waiting.png', fullPage: true });
  await page.locator('input[type=search]').fill('mince');
  await expect(waiting).toHaveCount(3);
  await page.locator('input[type=search]').fill('');

  // New product: the same list, and a form for anything else.
  await page.locator('.add-product-bar').click();
  await expect(page.locator('.sheet .ready-row')).toHaveCount(26);
  await page.getByRole('button', { name: /Something else/ }).click();
  // Nothing that doesn't fit meat: no water or rice, yards, barcodes, other categories or pictures.
  await expect(page.locator('.name-taps')).toHaveCount(0);
  await expect(page.locator('.unit-grid button')).toHaveText(['Piece', 'Kg', 'Litre']);
  await expect(page.locator('.form .scan-button')).toHaveCount(0);
  await page.locator('.select-like').click();
  await expect(page.locator('.cat-grid button')).toHaveCount(6);
  await page.locator('.sheet-backdrop.top .link-button').click();
  await page.locator('.pic-row').click();
  await expect(page.locator('.sheet-backdrop.top h3')).toHaveText(['Meat & milk']);
  await page.locator('.sheet-backdrop.top input[type=search]').fill('sugar');
  await expect(page.locator('.sheet-backdrop.top .food-photo-grid button')).toHaveCount(0);
  await page.locator('.sheet-backdrop.top .link-button').click();
  await page.locator('.sheet .link-button').click();

  await waiting.filter({ hasText: 'Beef mince' }).click();
  await expect(page.getByLabel('Name *')).toHaveValue('Beef mince');
  await expect(page.locator('.select-like')).toContainText('Beef');
  await expect(page.getByLabel('Price for 1 kg')).toBeFocused();
  await page.screenshot({ path: 'test-results/meat-6-form.png' });
  await page.getByLabel('Price for 1 kg').fill('17000');
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(waiting).toHaveCount(25);
  // A delivery is typed in kg, not in sacks.
  await page.locator('.buy-row', { hasText: 'Beef mince' }).getByRole('button', { name: 'Restock' }).click();
  await expect(page.locator('.pick3')).toHaveCount(0);
  await page.locator('.stepper input').fill('12.5');
  await page.getByRole('button', { name: 'Add 12.5 kg to stock' }).click();
  await expect(page.locator('.sheet')).toHaveCount(0);
  await tab(page, 'Sell');
  await expect(page.locator('.scan-button')).toHaveCount(0);
  await expect(product(page, 'Beef mince')).toContainText('/ kg');
  await expect(product(page, 'Beef mince')).toContainText('12.5 kg in stock');
  expect(errors).toEqual([]);
});

test('a meat shop sells milk by the litre', async ({ page }) => {
  const errors = await newShop(page);
  await page.getByRole('button', { name: /^Meat/ }).click();
  await page.getByLabel('Price of Camel milk').fill('6000');
  await page.locator('.ready-save button').click();
  await expect(product(page, 'Camel milk')).toContainText('6,000 / L');
  await product(page, 'Camel milk').click();
  await expect(page.getByText('or type the litres')).toBeVisible();
  await page.getByRole('button', { name: /^1½ L/ }).click();
  await expect(page.locator('.sheet .primary-button')).toHaveText('Add 1½ L · UGX 9,000');
  await page.locator('.sheet .primary-button').click();
  await page.locator('.cart-bar').click();
  await page.locator('.sheet .primary-button').click();
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: /^Confirm/ }).click();
  await tab(page, 'Report');
  await expect(page.locator('.screen')).toContainText('1½ L Camel milk');

  // A new milk product takes one tap, by the litre.
  await tab(page, 'Stock');
  await page.locator('.add-product-bar').click();
  await page.locator('.sheet .ready-row', { hasText: 'Cow milk' }).click();
  await expect(page.locator('.unit-grid button.active')).toHaveText('Litre');
  await expect(page.locator('.select-like')).toContainText('Milk');
  expect(errors).toEqual([]);
});

test('a meat shop stays one when the answer on this phone is gone, and the owner can change it', async ({ page }) => {
  await newShop(page);
  await page.getByRole('button', { name: /^Meat/ }).click();
  await expect(page.locator('.ready-list')).toBeVisible();
  // One product typed by hand, the ready list never saved.
  await tab(page, 'Stock');
  await page.locator('.add-product-bar').click();
  await page.getByRole('button', { name: /Something else/ }).click();
  await page.getByLabel('Name *').fill('camel milk');
  await page.getByRole('button', { name: 'Litre', exact: true }).click();
  await page.getByLabel('Price for 1 litre').fill('6000');
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.locator('.screen .ready-row')).toHaveCount(29);
  // Saved with the shop, not only on this phone: that is lost at the next login.
  await expect.poll(() => page.evaluate(() => localStorage.getItem('dukaan.sells'))).toBe(null);
  await page.reload();
  await tab(page, 'Stock');
  await expect(page.locator('.screen .ready-row')).toHaveCount(29);

  // More → Shop: a shop that sells many things, and back.
  const change = async (to: string) => {
    await tab(page, 'More');
    await page.locator('.shop-row', { hasText: 'My Shop' }).click();
    await page.locator('.settings-card select').selectOption(to);
    await page.locator('.settings-card').getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.settings-card').getByRole('button', { name: 'Saved ✓' })).toBeVisible();
    await tab(page, 'Stock');
  };
  await change('shop');
  await expect(page.locator('.stock-list, .buy-soon').first()).toBeVisible();
  await expect(page.locator('.screen .ready-row')).toHaveCount(0);
  await page.locator('.add-product-bar').click();
  await expect(page.locator('.name-row button').first()).toContainText('Water');
  await page.locator('.sheet .link-button').click();
  await page.reload();
  await tab(page, 'Stock');
  await expect(page.getByPlaceholder('Name or barcode')).toBeVisible();
  await expect(page.locator('.screen .ready-row')).toHaveCount(0);
  await change('meat');
  await expect(page.locator('.screen .ready-row')).toHaveCount(29);

  // A shop from before, saved nowhere as a meat shop, but it sells only meat and milk.
  await change('shop');
  await page.evaluate(() => localStorage.removeItem('dukaan.sells'));
  await page.reload();
  await tab(page, 'Stock');
  await expect(page.locator('.screen .ready-row')).toHaveCount(29);
});

test('a shop that sells many things is asked once and starts as before', async ({ page }) => {
  await newShop(page);
  await page.getByRole('button', { name: /Many things/ }).click();
  await expect(page.locator('.start-card')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.add-tile')).toBeVisible();
  await expect(page.locator('.start-card')).toHaveCount(0);
  await page.locator('.add-tile').click();
  await expect(page.locator('.name-row button').first()).toContainText('Water');
  await expect(page.locator('.unit-grid button')).toHaveText(['Piece', 'Kg', 'Metre', 'Yard']);
  await expect(page.locator('.form .scan-button')).toBeVisible();
});

test('the ready list in Somali', async ({ page }) => {
  await newShop(page, 'so');
  await page.getByRole('button', { name: /Hilib/ }).first().click();
  await page.getByLabel("Qiimaha Hilib lo' shiidan").fill('16000');
  await page.screenshot({ path: 'test-results/meat-so-prices.png' });
  await page.locator('.ready-save button').click();
  await expect(product(page, "Hilib lo' shiidan")).toBeVisible();
});

test('sign-up asks what the shop sells, not a restaurant', async ({ page }) => {
  await page.goto('http://localhost:4174');
  await page.getByRole('button', { name: /^Meat/ }).click();
  await expect(page.locator('.business-type.active', { hasText: 'Meat' })).toBeVisible();
  // Real pictures, not emojis: Shop, Restaurant and Meat.
  const pictures = page.locator('.business-icon img');
  await expect(pictures).toHaveCount(3);
  await expect.poll(() => pictures.evaluateAll((all) => all.every((img) => (img as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await page.locator('.business-types').first().scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/meat-0-signup.png', fullPage: true });
  await page.getByRole('button', { name: /Restaurant/ }).click();
  await expect(page.getByText('What do you sell?')).toHaveCount(0);
});

test('the answer at sign-up is kept while the shop waits for approval, and no list shows before the shop has arrived', async ({ page }) => {
  const user = { id: '22222222-2222-4222-8222-222222222222', aud: 'authenticated', email: 'meat@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' };
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const session = { access_token: `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user.id, exp, role: 'authenticated' })}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user };
  let approved = false;
  let shopMade = false;
  await page.route('**/fake-powersync/**', (route) => route.fulfill({ status: 401, body: '' }));
  await page.route('**/fake-supabase/**', (route) => {
    const url = route.request().url();
    if (url.includes('/auth/v1/signup')) return route.fulfill({ json: session });
    if (url.includes('/auth/v1/user')) return route.fulfill({ json: user });
    if (url.includes('/rest/v1/shops') && route.request().method() === 'POST') shopMade = true;
    if (url.includes('/shop_members')) return route.fulfill({ json: shopMade ? [{ role: 'owner' }] : [] });
    if (url.includes('join_shop_by_invite')) return route.fulfill({ json: null });
    if (url.includes('my_shop_access')) {
      const day = 24 * 60 * 60 * 1000;
      return route.fulfill({ json: { approved_at: approved ? '2026-01-01T00:00:00Z' : null, paid_until: approved ? new Date(Date.now() + 30 * day).toISOString() : null, last_paid_at: null, rejected: false, is_admin: false, now: new Date().toISOString() } });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto('http://localhost:4174');
  await page.getByRole('button', { name: /^Meat/ }).click();
  await page.getByPlaceholder('Shop name').fill('Hodan Meat');
  await page.getByPlaceholder('Your phone (WhatsApp)').fill('0772123456');
  await page.getByPlaceholder('Email').fill(user.email);
  await page.getByPlaceholder(/Password/).fill('secret123');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Waiting for approval')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('dukaan.sells'))).toBe('meat');

  // Approved, but nothing has come down from online yet: an empty list on this
  // phone doesn't mean an empty shop, so nothing can be added twice.
  approved = true;
  await page.getByRole('button', { name: 'Check again' }).click();
  await expect(page.getByPlaceholder('Name', { exact: true })).toBeVisible();
  await expect(page.locator('.add-tile')).toBeVisible();
  await expect(page.locator('.ready-list')).toHaveCount(0);
});
