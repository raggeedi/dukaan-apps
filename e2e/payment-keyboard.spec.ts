import { expect, test, type Locator, type Page } from '@playwright/test';
import { cashGiven, openApp, product, tab } from './helpers';

// Cash is typed on the phone's own number keyboard. It covers the bottom of the
// screen, and the price, the change and Confirm must still be seen above it.
const KEYBOARD = 240;

// The test browser has no such keyboard: this says what the real one does, that
// less of the page is seen while a box is typed in.
async function phoneKeyboard(page: Page) {
  await page.addInitScript((covered) => {
    const real = window.visualViewport!;
    const typing = () => document.activeElement instanceof HTMLInputElement;
    Object.defineProperty(real, 'height', { get: () => window.innerHeight - (typing() ? covered : 0) });
    for (const event of ['focusin', 'focusout']) document.addEventListener(event, () => setTimeout(() => real.dispatchEvent(new Event('resize')), 20));
  }, KEYBOARD);
}

// Really seen: inside the part above the keyboard, with nothing drawn over it.
async function expectSeen(page: Page, what: Locator, keyboard = KEYBOARD) {
  await expect
    .poll(() =>
      what.evaluate((el, covered) => {
        const { left, top, width, height, bottom } = el.getBoundingClientRect();
        const on = (y: number) => {
          const hit = document.elementFromPoint(left + width / 2, y);
          return !!hit && (el.contains(hit) || hit.contains(el));
        };
        return top >= 0 && bottom <= window.innerHeight - covered + 1 && on(top + 3) && on(top + height - 3);
      }, keyboard),
    )
    .toBe(true);
}

async function toCheckout(page: Page) {
  for (const name of ['Cooking oil 1L', 'Bread']) await product(page, name).click(); // 14,500
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
}
const confirm = (page: Page) => page.locator('.pay-foot .primary-button');

test.describe('on a small phone', () => {
  test.use({ viewport: { width: 360, height: 616 } });

  test('the page fits, and price, change and Confirm stay above the keyboard', async ({ page }) => {
    await phoneKeyboard(page);
    const errors = await openApp(page);
    await toCheckout(page);
    const exact = page.getByRole('button', { name: 'Exact' });
    for (const part of [page.locator('.pay-bar'), cashGiven(page), exact, confirm(page)]) await expectSeen(page, part, 0);

    await expect(cashGiven(page)).toHaveAttribute('inputmode', 'numeric');
    await cashGiven(page).click();
    await page.keyboard.type('20000');
    await expect(page.locator('.pay-bar')).toHaveText(/To pay.*14,500.*Change to give.*5,500/);
    for (const part of [page.locator('.pay-bar'), page.locator('.pay-result'), cashGiven(page), exact, confirm(page)]) await expectSeen(page, part);

    // ✓ on the keyboard closes it; the page takes the whole screen again.
    await page.keyboard.press('Enter');
    await expect(page.locator('.sheet-backdrop.keyboard')).toHaveCount(0);
    await confirm(page).click();
    await expect(page.locator('.toast')).toContainText(/Give change UGX\s5,500/);
    expect(errors).toEqual([]);
  });

  test('cash and mobile money, and a client who pays part', async ({ page }) => {
    await phoneKeyboard(page);
    await openApp(page);
    await toCheckout(page);
    await page.getByRole('button', { name: /Client$/ }).click();
    await page.getByRole('button', { name: /Sarah Nakato/ }).click();
    await page.getByRole('button', { name: 'Cash and mobile money together' }).click();
    const sent = page.getByLabel('Amount they sent');
    await page.keyboard.type('8000'); // the box is ready to type in
    await expect(sent).toHaveValue('8,000');
    await expect(page.locator('.pay-bar')).toHaveText(/Left to pay in cash.*6,500.*Bill UGX\s14,500/);
    for (const part of [page.locator('.pay-bar'), sent]) await expectSeen(page, part);
    await cashGiven(page).click();
    await page.keyboard.type('4000');
    await expect(page.locator('.pay-result')).toHaveText(/You demand.*2,500/);
    for (const part of [page.locator('.pay-bar'), cashGiven(page), confirm(page)]) await expectSeen(page, part);

    // Only part by phone, nothing in cash.
    await page.locator('.pay-methods').first().getByRole('button', { name: /MTN MoMo/ }).click();
    await page.getByRole('button', { name: 'Only part' }).click();
    await page.keyboard.type('10000');
    await expect(page.locator('.pay-bar')).toHaveText(/To pay.*14,500.*You demand.*4,500/);
    for (const part of [page.locator('.pay-bar'), sent, confirm(page)]) await expectSeen(page, part);
  });

  test('in Somali, where the words are longer, the cash box is not under Confirm', async ({ page }) => {
    await phoneKeyboard(page);
    await openApp(page);
    for (const name of ['Cooking oil 1L', 'Bread']) await product(page, name).click();
    await tab(page, 'More');
    await page.getByRole('button', { name: 'Soomaali' }).click();
    await page.locator('nav button').first().click();
    await page.locator('.cart-bar').click();
    await page.locator('.sheet .primary-button').click();
    await page.locator('.pay-method.together').click();
    await page.keyboard.type('100');
    const cash = page.getByLabel('Qor lacagta uu iibsaduhu ku siiyay');
    await cash.click();
    await page.keyboard.type('90000');
    for (const part of [page.locator('.pay-bar'), page.locator('.cash-display').last(), page.locator('.pay-foot button')]) await expectSeen(page, part);
  });

  test('a restaurant table pays on the same page', async ({ page }) => {
    await phoneKeyboard(page);
    await openApp(page);
    await tab(page, 'More');
    await page.getByRole('button', { name: /Shop name and type/ }).click();
    await page.getByLabel('Business type').selectOption('restaurant');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('nav')).toContainText('Menu');
    await tab(page, 'Sell');
    await product(page, 'Chapati').click(); // 1,000
    await page.getByRole('button', { name: 'Save, pay later' }).click();
    await page.locator('.table-grid').getByRole('button', { name: '4', exact: true }).click();
    await page.getByRole('button', { name: 'Save · Table 4' }).click();
    await page.locator('.wait-chip').first().click();
    await page.getByRole('button', { name: /^Pay UGX/ }).click();
    await cashGiven(page).click();
    await page.keyboard.type('5000');
    await expect(page.locator('.pay-result')).toHaveText(/Change to give.*4,000/);
    await expect(page.locator('.toast')).toHaveCount(0);
    for (const part of [page.locator('.pay-bar'), cashGiven(page), confirm(page)]) await expectSeen(page, part);
    await confirm(page).click();
    await expect(page.locator('.toast')).toContainText(/Give change UGX\s4,000/);
  });
});

test('typing after Exact or a note replaces the amount', async ({ page }) => {
  await openApp(page);
  await toCheckout(page);
  const cash = cashGiven(page);
  await page.getByRole('button', { name: '20,000', exact: true }).click();
  await expect(cash).toHaveValue('20,000');
  await cash.click();
  await expect.poll(() => cash.evaluate((el: HTMLInputElement) => el.selectionEnd! - el.selectionStart!)).toBe(6);
  await page.keyboard.type('15000');
  await expect(cash).toHaveValue('15,000');
});

// Nothing in the pay bar is wider than its box.
const barFits = (page: Page) => page.locator('.pay-bar > div').evaluateAll((all) => all.every((el) => el.scrollWidth <= el.clientWidth));

test.describe('on the smallest phones', () => {
  test.use({ viewport: { width: 280, height: 500 } });

  test('a very big amount fits, and the box typed in is not under Confirm', async ({ page }) => {
    await phoneKeyboard(page);
    await openApp(page);
    await toCheckout(page);
    await cashGiven(page).click();
    // (Typed at a person's speed: this many digits at once and Enter is a barcode scanner.)
    await page.keyboard.type('999999999', { delay: 100 });
    await expect(page.locator('.pay-result')).toHaveText(/999,985,499/);
    expect(await barFits(page)).toBe(true);
    for (const part of [page.locator('.pay-bar'), cashGiven(page)]) await expectSeen(page, part);
    // ✓ closes the keyboard, and Confirm is there.
    await page.keyboard.press('Enter');
    await expectSeen(page, confirm(page), 0);
  });
});

test('a digit in the middle can be fixed, and dollars take cents', async ({ page }) => {
  await openApp(page);
  await toCheckout(page);
  const cash = cashGiven(page);
  await cash.click();
  await page.keyboard.type('15000');
  await expect(cash).toHaveValue('15,000');
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowLeft'); // 15|,000
  await page.keyboard.press('Backspace');
  await expect(cash).toHaveValue('1,000');
  await page.keyboard.type('67');
  await expect(cash).toHaveValue('167,000');
  await page.getByRole('button', { name: 'Back to cart' }).click();
  await page.locator('.sheet').getByRole('button', { name: 'Close' }).or(page.locator('.sheet-header .link-button')).first().click();

  await tab(page, 'More');
  await page.getByRole('button', { name: /Money and payments/ }).click();
  await page.locator('.pick-row').nth(1).click();
  await page.locator('.radio-list button', { hasText: 'US dollar' }).click();
  await page.getByRole('button', { name: 'Keep the same numbers' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.money-summary')).toContainText('US dollar');
  await tab(page, 'Sell');
  await page.locator('.cart-bar').click();
  await page.getByRole('button', { name: 'Next: payment' }).click();
  await expect(cash).toHaveAttribute('inputmode', 'decimal');
  await cash.click();
  await page.keyboard.type('20000,50');
  await expect(cash).toHaveValue('20000,50');
  await expect(page.locator('.pay-result')).toHaveText(/Change to give.*5,500\.50/);
});

test('numbers typed at once after a box is tapped are all kept', async ({ page }) => {
  await openApp(page);
  await toCheckout(page);
  const cash = cashGiven(page);
  for (let i = 0; i < 25; i++) {
    // 1 was typed before; it is wiped and a new amount typed very fast.
    await cash.fill('1');
    await cash.blur();
    await cash.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    for (const digit of '134') await page.keyboard.type(digit);
    await expect(cash).toHaveValue('134');
  }
});
