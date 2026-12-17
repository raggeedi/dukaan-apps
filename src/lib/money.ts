// The shop's currency. It starts as UGX and is changed by setCurrency()
// when the shop settings load (see App.tsx), e.g. to KES or BDT.
let currency = 'UGX';

export function setCurrency(code: string) {
  currency = code;
}

// The shop's currency code on its own, e.g. "UGX".
export const currencyCode = () => currency;

// Turns 5500 into "UGX 5,500".
export function formatMoney(amount: number): string {
  return `${currency} ${amount.toLocaleString('en-US')}`;
}

// Currencies the shop can choose in More → Shop.
export const CURRENCIES = ['UGX', 'KES', 'TZS', 'RWF', 'BDT', 'USD'];

// Short money for small boxes: UGX 186k, UGX 1.24M.
export function formatShort(amount: number): string {
  const sign = amount < 0 ? '−' : '';
  const n = Math.abs(amount);
  if (n >= 1_000_000) return `${sign}${currency} ${(n / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (n >= 10_000) return `${sign}${currency} ${Math.round(n / 1000)}k`;
  return `${sign}${currency} ${n.toLocaleString('en-US')}`;
}
