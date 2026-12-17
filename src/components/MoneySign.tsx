import type { ReactElement } from 'react';
import { currencyCode, moneyNumber } from '../lib/money';

// Small flags drawn in code (flag emojis show as plain letters on Windows).
// Each is 30 × 20, like a real flag, and is used as the money's sign:
// the Uganda flag before a UGX amount, the Somaliland flag before Sh.SL...

function starPoints(cx: number, cy: number, r: number) {
  const pts: string[] = [];
  for (let k = 0; k < 10; k++) {
    const len = k % 2 ? r * 0.382 : r;
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    pts.push(`${(cx + len * Math.cos(a)).toFixed(2)},${(cy + len * Math.sin(a)).toFixed(2)}`);
  }
  return pts.join(' ');
}

const FLAGS: Record<string, ReactElement> = {
  // Uganda: black, yellow, red twice; a white circle with the crane.
  UG: (
    <>
      <rect width="30" height="20" fill="#000" />
      <rect y="3.33" width="30" height="3.33" fill="#FCDC04" />
      <rect y="6.67" width="30" height="3.33" fill="#D90000" />
      <rect y="13.33" width="30" height="3.33" fill="#FCDC04" />
      <rect y="16.67" width="30" height="3.34" fill="#D90000" />
      <circle cx="15" cy="10" r="4.3" fill="#fff" />
      <path d="M14 7.6l1.6.4-.5 1.3 1.2 2.6h-1l-.8-1.7-.9 1.7h-.8l1-2.2z" fill="#000" />
    </>
  ),
  // Kenya: black, red, green with white lines and a shield.
  KE: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect width="30" height="5.6" fill="#000" />
      <rect y="7" width="30" height="6" fill="#BB0000" />
      <rect y="14.4" width="30" height="5.6" fill="#006600" />
      <ellipse cx="15" cy="10" rx="2.6" ry="5.2" fill="#BB0000" stroke="#000" strokeWidth=".8" />
    </>
  ),
  // Tanzania: green and blue, split by a black band edged in yellow.
  TZ: (
    <>
      <rect width="30" height="20" fill="#1EB53A" />
      <path d="M30 0v20H0z" fill="#00A3DD" />
      <path d="M0 20L30 0" stroke="#FCD116" strokeWidth="7" />
      <path d="M0 20L30 0" stroke="#000" strokeWidth="4.4" />
    </>
  ),
  // Rwanda: blue, yellow, green with a sun.
  RW: (
    <>
      <rect width="30" height="20" fill="#00A1DE" />
      <rect y="10" width="30" height="5" fill="#FAD201" />
      <rect y="15" width="30" height="5" fill="#20603D" />
      <circle cx="24" cy="5" r="2.2" fill="#FAD201" />
    </>
  ),
  // Somalia: light blue with a white star.
  SO: (
    <>
      <rect width="30" height="20" fill="#4189DD" />
      <polygon points={starPoints(15, 10.6, 6.2)} fill="#fff" />
    </>
  ),
  // Somaliland: green, white, red with a black star. The writing on the green
  // band is too small to read at this size, so it is a thin white line.
  SL: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect width="30" height="6.67" fill="#006D21" />
      <rect y="13.33" width="30" height="6.67" fill="#D21034" />
      <path d="M9 3.6c1.5-1 2.5 1 4 0s2.5 1 4 0 2.5 1 4 0" stroke="#fff" strokeWidth=".9" fill="none" />
      <polygon points={starPoints(15, 10.3, 3.1)} fill="#000" />
    </>
  ),
  // Ethiopia: green, yellow, red with a blue circle.
  ET: (
    <>
      <rect width="30" height="20" fill="#DA121A" />
      <rect width="30" height="13.33" fill="#FCDD09" />
      <rect width="30" height="6.67" fill="#078930" />
      <circle cx="15" cy="10" r="4" fill="#0F47AF" />
    </>
  ),
  // Bangladesh: green with a red circle.
  BD: (
    <>
      <rect width="30" height="20" fill="#006A4E" />
      <circle cx="13.5" cy="10" r="6" fill="#F42A41" />
    </>
  ),
};

// Which flag goes with which money.
const FLAG_OF_CURRENCY: Record<string, string> = {
  UGX: 'UG', KES: 'KE', TZS: 'TZ', RWF: 'RW', SOS: 'SO', SLSH: 'SL', ETB: 'ET', BDT: 'BD',
};

// A country's flag, e.g. <Flag country="SL" />. Height in pixels.
export function Flag({ country, size = 18 }: { country: string; size?: number }) {
  const art = FLAGS[country];
  if (!art) return <span className="flag-other">🌍</span>;
  return (
    <svg className="flag" height={size} width={size * 1.5} viewBox="0 0 30 20" role="img" aria-label={country}>
      <clipPath id={`flag-${country}`}>
        <rect width="30" height="20" rx="2.5" />
      </clipPath>
      <g clipPath={`url(#flag-${country})`}>{art}</g>
    </svg>
  );
}

// The sign of a money: a green $ for the dollar, the flag for the others.
export function MoneySign({ code = currencyCode(), size = 18 }: { code?: string; size?: number }) {
  if (code === 'USD')
    return (
      <span className="usd-sign" style={{ width: size, height: size, fontSize: size * 0.68 }} aria-label="$">
        $
      </span>
    );
  const country = FLAG_OF_CURRENCY[code];
  if (!country) return <span className="money-code">{code}</span>;
  return <Flag country={country} size={size} />;
}

// An amount with its sign in front: [flag] 8,500 or ($) 6.50.
export function Money({ amount, code = currencyCode(), size = 18, className }: { amount: number; code?: string; size?: number; className?: string }) {
  return (
    <span className={className ? `money ${className}` : 'money'}>
      {amount < 0 && '−'}
      <MoneySign code={code} size={size} />
      {moneyNumber(Math.abs(amount), code)}
    </span>
  );
}
