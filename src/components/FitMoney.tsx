import type { CSSProperties } from 'react';
import { formatShort } from '../lib/money';

// An amount in a small box. The letters get smaller when the amount is long, so
// the whole number shows (see .fit-money in styles.css).
export function FitMoney({ amount, className = '' }: { amount: number; className?: string }) {
  const text = formatShort(amount);
  return (
    <strong className={`fit-money ${className}`} style={{ '--len': text.length } as CSSProperties}>
      {text}
    </strong>
  );
}
