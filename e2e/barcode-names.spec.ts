import { expect, test, type Page } from '@playwright/test';

// Names other shops gave to barcodes, on a phone logged in to an online shop.
const ONLINE = 'http://localhost:4174';
const SHOP = '11111111-1111-1111-1111-111111111111';
type Name = { barcode: string; name: string | null; changed_at: string };

async function onlinePhone(page: Page, names: () => Name[] | 'missing') {
  const asked: { p_since: string | null; p_after: string }[] = [];
  await page.route('**/fake-supabase/**', (route) => {
    if (!route.request().url().includes('/rpc/shared_barcode_names')) {
      return route.fulfill({ status: 401, json: { message: 'not logged in' } });
    }
    const list = names();
    // The SQL file was not run online yet.
    if (list === 'missing') return route.fulfill({ status: 404, json: { code: 'PGRST202', message: 'Could not find the function' } });
    const body = route.request().postDataJSON() as { p_since: string | null; p_after: string };
    asked.push(body);
    const after = (n: Name) => n.changed_at > (body.p_since ?? '') || (n.changed_at === body.p_since && n.barcode > body.p_after);
    return route.fulfill({ json: list.filter(after) });
  });
  await page.route('**/fake-powersync/**', (route) => route.fulfill({ status: 401, body: '' }));
  await page.addInitScript((shop) => {
    localStorage.setItem('dukaan.shopId', shop);
    localStorage.setItem('dukaan.role', 'owner');
    localStorage.setItem('dukaan.userId', 'user-1');
  }, SHOP);
  await page.goto(ONLINE);
  await expect(page.getByPlaceholder('Name or barcode')).toBeVisible({ timeout: 30_000 });
  return asked;
}

async function scan(page: Page, code: string) {
  await page.getByPlaceholder('Name or barcode').fill(code);
  await page.getByPlaceholder('Name or barcode').press('Enter');
  await expect(page.getByText(`New barcode ${code}`)).toBeVisible();
}
const nameBox = (page: Page) => page.getByLabel('Name *');
const hint = (page: Page) => page.getByText('This name comes from other shops');
const COLA: Name = { barcode: '05449000000996', name: 'Coca Cola 500ml', changed_at: '2026-12-23T10:00:00.123456+00:00' };
const OMO: Name = { barcode: '00036000291452', name: 'Omo 1kg', changed_at: '2026-12-23T11:00:00.5+00:00' };

test('a new barcode gets the name another shop gave it, also with no internet', async ({ page, context }) => {
  const asked = await onlinePhone(page, () => [COLA]);
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(true);
  await page.waitForTimeout(500); // the list is written on the phone
  await context.setOffline(true);

  await scan(page, '5449000000996');
  await expect(nameBox(page)).toHaveValue('Coca Cola 500ml');
  await expect(hint(page)).toBeVisible();
  await expect(page.locator('.pic-row img')).toHaveAttribute('src', /soda/); // and its picture
  await expect(page.getByLabel('Selling price')).toBeFocused();
  await page.screenshot({ path: 'test-results/barcode-name.png' });

  // It is only a suggestion.
  await nameBox(page).fill('Kooka weyn');
  await expect(hint(page)).toBeHidden();
  await page.getByLabel('Selling price').fill('1');
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.locator('.product-card', { hasText: 'Kooka weyn' })).toBeVisible();
});

test('a name another shop wrote in Somali comes in English on an English phone', async ({ page }) => {
  await onlinePhone(page, () => [{ ...COLA, name: 'Biyo Zamzam 500ml' }]);
  await scan(page, '5449000000996');
  await expect(nameBox(page)).toHaveValue('Zamzam water 500ml');
  await expect(hint(page)).toBeVisible();
  await expect(page.locator('.select-like')).toContainText('Drinks');
});

test('a name added since the last download is found, and only new names come down', async ({ page }) => {
  const list = [COLA];
  const asked = await onlinePhone(page, () => list);
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  list.push(OMO);
  await scan(page, '036000291452');
  await expect(nameBox(page)).toHaveValue('Omo 1kg');
  expect(asked[asked.length - 1]).toEqual({ p_since: COLA.changed_at, p_after: COLA.barcode });
});

test('a name typed while the phone is still asking stays', async ({ page }) => {
  const list: Name[] = [];
  await onlinePhone(page, () => list);
  await page.route('**/rpc/shared_barcode_names', async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.fulfill({ json: [COLA] });
  });
  await scan(page, '5449000000996');
  await nameBox(page).fill('My name');
  await page.waitForResponse('**/rpc/shared_barcode_names');
  await page.waitForTimeout(500);
  await expect(nameBox(page)).toHaveValue('My name');
});

test('everything works as before until the SQL file is run online', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await onlinePhone(page, () => 'missing');
  await scan(page, '5449000000996');
  await expect(nameBox(page)).toHaveValue('');
  await nameBox(page).fill('Cola');
  await page.getByLabel('Selling price').fill('1');
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.locator('.product-card', { hasText: 'Cola' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the admin corrects and hides names', async ({ page }) => {
  const saved: unknown[] = [];
  await page.route('**/fake-supabase/**', (route) => {
    const url = route.request().url();
    if (url.includes('/rpc/admin_barcode_names')) {
      return route.fulfill({ json: [{ barcode: COLA.barcode, name: 'Rude name', shop_name: 'Rude name', shops: 2, fixed: false, hidden: false }] });
    }
    if (url.includes('/rpc/admin_set_barcode_name')) {
      saved.push(route.request().postDataJSON());
      return route.fulfill({ status: 204, body: '' });
    }
    if (url.includes('/rpc/admin_')) return route.fulfill({ json: [] });
    return route.fulfill({ status: 401, json: { message: 'not logged in' } });
  });
  await page.addInitScript(() => localStorage.setItem('dukaan.isAdmin', '1'));
  await page.goto(`${ONLINE}/#admin`);
  await page.getByRole('button', { name: 'Barcode names' }).click();
  const row = page.locator('.app-error', { hasText: 'Rude name' });
  await expect(row).toContainText('5449000000996 · 2 shops');
  await row.click();
  await page.screenshot({ path: 'test-results/admin-barcode-names.png' });
  await page.getByRole('button', { name: 'Hide' }).click();
  await expect.poll(() => saved).toEqual([{ p_barcode: COLA.barcode, p_name: '', p_hidden: true }]);
  await row.click();
  await page.getByLabel('Name', { exact: true }).fill('Coca Cola');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect.poll(() => saved[1]).toEqual({ p_barcode: COLA.barcode, p_name: 'Coca Cola', p_hidden: false });
});

test('the name of an earlier barcode never lands on the next one', async ({ page }) => {
  await onlinePhone(page, () => []);
  await page.route('**/rpc/shared_barcode_names', async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.fulfill({ json: [COLA] });
  });
  await scan(page, '5449000000996');
  const code = page.getByRole('textbox', { name: 'Barcode' });
  await code.fill('036000291452'); // another packet, which has no name yet
  await code.press('Enter');
  await page.waitForResponse('**/rpc/shared_barcode_names');
  await page.waitForTimeout(500);
  await expect(nameBox(page)).toHaveValue('');
});
