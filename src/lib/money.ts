// The shop's currency. It starts as UGX and is changed by setCurrency()
// when the shop settings load (see App.tsx), e.g. to KES or BDT.
let currency = 'UGX';

export function setCurrency(code: string) {
  currency = code;
}

// Turns 5500 into "UGX 5,500".
export function formatMoney(amount: number): string {
  return `${currency} ${amount.toLocaleString('en-US')}`;
}

// Currencies the shop can choose in More → Shop.
export const CURRENCIES = ['UGX', 'KES', 'TZS', 'RWF', 'BDT', 'USD'];
