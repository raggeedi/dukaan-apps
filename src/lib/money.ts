// The shop's currency. Later this will come from the `shops` table.
export const CURRENCY = 'UGX';

// Turns 5500 into "UGX 5,500".
export function formatMoney(amount: number): string {
  return `${CURRENCY} ${amount.toLocaleString('en-US')}`;
}
