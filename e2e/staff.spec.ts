import { expect, test } from '@playwright/test';
import { openApp, tab } from './helpers';

test('a cashier with a PIN can sell but cannot see profit or settings', async ({ page }) => {
  await openApp(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: /Staff/ }).click();
  await page.getByPlaceholder('Name', { exact: true }).fill('Test Amina');
  await page.getByPlaceholder('PIN', { exact: true }).fill('4321');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Test Amina').first()).toBeVisible();

  // The owner sees profit.
  await tab(page, 'Report');
  await expect(page.locator('.kpi.profit')).toBeVisible();

  // Switch to the cashier: a wrong PIN is refused, the right one works.
  await tab(page, 'More');
  await page.getByRole('button', { name: /Switch user/ }).click();
  await page.locator('.client-row', { hasText: 'Test Amina' }).click();
  await page.locator('.pin-input').fill('1111');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText('Wrong PIN. Try again.')).toBeVisible();
  await page.locator('.pin-input').fill('4321');
  await page.getByRole('button', { name: 'Unlock' }).click();

  await tab(page, 'Sell');
  await expect(page.getByText('Selling as Test Amina')).toBeVisible();
  await tab(page, 'Report');
  await expect(page.locator('.kpi.profit')).toHaveCount(0);
  await tab(page, 'More');
  await expect(page.getByRole('button', { name: /Staff/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Money and payments/ })).toHaveCount(0);
});

test('a phone left on a removed cashier does not become the owner’s', async ({ page }) => {
  await openApp(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: /Staff/ }).click();
  await page.getByPlaceholder('Name', { exact: true }).fill('Test Amina');
  await page.getByPlaceholder('PIN', { exact: true }).fill('4321');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.locator('.history-row', { hasText: 'Owner' }).getByRole('button', { name: /PIN/ }).click();
  await page.getByPlaceholder(/New PIN for/).fill('9876');
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  const switchTo = async (name: string, pin: string) => {
    await page.getByRole('button', { name: /Switch user/ }).click();
    await page.locator('.client-row', { hasText: name }).click();
    await page.locator('.pin-input').fill(pin);
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(page.locator('.pin-input')).toHaveCount(0);
  };
  await switchTo('Test Amina', '4321');
  const amina = await page.evaluate(() => localStorage.getItem('dukaan.staffId')!);
  await switchTo('Owner', '9876'); // the Staff list is still open
  page.once('dialog', (d) => void d.accept());
  await page.locator('.history-row', { hasText: 'Test Amina' }).getByRole('button', { name: 'Remove' }).click();
  await expect(page.locator('.history-row', { hasText: 'Test Amina' })).toHaveCount(0);

  // As if the owner removed her on another phone, while this one was on her.
  await page.evaluate((id) => localStorage.setItem('dukaan.staffId', id), amina);
  await page.reload();
  await expect(page.getByText('Selling as Worker')).toBeVisible({ timeout: 30_000 });
  await tab(page, 'Report');
  await expect(page.locator('.kpi').first()).toBeVisible();
  await expect(page.locator('.kpi.profit')).toHaveCount(0);
  await tab(page, 'More');
  await expect(page.getByRole('button', { name: /Money and payments/ })).toHaveCount(0);
  // The owner gets back in with the PIN.
  await switchTo('Owner', '9876');
  await expect(page.getByRole('button', { name: /Money and payments/ })).toBeVisible();
});

test('on a computer, the email box and Save are not behind the bottom menu', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 997 });
  await openApp(page);
  await tab(page, 'More');
  await page.getByRole('button', { name: /Staff/ }).click();
  await page.getByPlaceholder('Name', { exact: true }).fill('Test Amina');
  await page.getByPlaceholder('PIN', { exact: true }).fill('4321');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const row = page.locator('.history-row', { hasText: 'Test Amina' });
  for (const [button, box] of [['PIN', /New PIN for/], ['Email', /Email for/]] as const) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await row.getByRole('button', { name: button }).click();
    await page.getByPlaceholder(box).fill(button === 'PIN' ? '9876' : 'amina@example.com');
    const save = page.getByRole('button', { name: 'Save', exact: true });
    const [at, menu] = [(await save.boundingBox())!, (await page.locator('nav').boundingBox())!];
    expect(at.y + at.height).toBeLessThan(menu.y);
    await page.getByPlaceholder(box).press('Enter'); // saves too
    await expect(save).toHaveCount(0);
  }
  await expect(row).toContainText('amina@example.com');
});

test('a row low on the More tab opens where it can be seen, not behind the bottom menu', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openApp(page);
  await tab(page, 'More');
  const menu = (await page.locator('nav').boundingBox())!.y;
  const inside = page.locator('.shop-row.open + *');
  for (const name of ['Money and payments', 'Staff', 'Receipts']) {
    const row = page.locator('.shop-row', { hasText: name });
    // Just above the menu, then tapped (the one opened before closes).
    await row.evaluate((e, y) => window.scrollBy(0, e.getBoundingClientRect().bottom - y + 6), menu);
    await row.evaluate((e: HTMLElement) => e.click());
    await expect(row).toHaveClass(/open/);
    await expect.poll(async () => (await row.boundingBox())!.y).toBeGreaterThanOrEqual(0);
    await expect.poll(async () => (await inside.boundingBox())!.y).toBeLessThan(menu / 2);
  }
  // The same for the list of countries inside Money and payments.
  await page.locator('.shop-row', { hasText: 'Money and payments' }).click();
  const country = page.locator('.pick-row').first();
  await country.evaluate((e, y) => window.scrollBy(0, e.getBoundingClientRect().bottom - y + 6), menu);
  await country.evaluate((e: HTMLElement) => e.click());
  await expect.poll(async () => (await page.locator('.country-list').boundingBox())!.y).toBeLessThan(menu / 2);
});
