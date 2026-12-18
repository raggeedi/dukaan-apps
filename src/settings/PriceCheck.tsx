import { useState } from 'react';
import { useQuery } from '@powersync/react';
import { currencyCode, decimalsOf, formatMoney } from '../lib/money';
import { USUAL_PER_DOLLAR, ratesPerDollar } from '../lib/shopMoney';
import { FixPrices } from './MoneySettings';
import { t } from '../i18n/i18n';

// The owner's warning on the Sell screen when the prices are clearly still
// shilling numbers in a dollar shop: bread at $5,500.00. This happens when a
// shop's money was changed to dollars with "Keep the same numbers" (or before
// the app could change prices). One tap opens the fix, already filled in:
// Uganda shilling (the demo prices) at $1 = 3,700.

const HIDE_KEY = 'dukaan.priceCheckHidden';

export function PriceCheck() {
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_KEY) === currencyCode());
  const [fixing, setFixing] = useState(false);
  const [fixed, setFixed] = useState(false);
  const { data: rows } = useQuery<{ name: string; price: number }>(
    'SELECT name, price FROM products WHERE archived_at IS NULL AND price > 0 ORDER BY price',
  );
  const code = currencyCode();
  // Half of the products cost more than this.
  const middle = rows.length ? rows[Math.floor(rows.length / 2)].price : 0;
  // Only money with cents (the dollar): a middle price of $100 or more in a
  // corner shop means shilling numbers. A shop that really sells dear things
  // can say so once ("Prices are right") and the warning goes.
  const looksWrong = decimalsOf(code) > 0 && rows.length >= 3 && middle >= 100 * 10 ** decimalsOf(code);

  if (fixed) return <p className="price-check good">{t('Prices changed ✓')}</p>;
  if (hidden || !looksWrong) return null;

  const example = rows.find((r) => r.price === middle) ?? rows[0];
  const saved = ratesPerDollar();
  const savedRates: Record<string, string> = {};
  for (const [c, n] of Object.entries({ ...USUAL_PER_DOLLAR, ...saved })) savedRates[c] = String(n);
  // The demo prices are Uganda shillings; a shop that typed a Uganda rate
  // already, or none, most likely has those.
  const likely = 'UGX';

  return (
    <div className="price-check">
      <b>⚠️ {t('Prices look wrong')}</b>
      <p>
        {t('{name} costs {money}. These look like shilling numbers, not dollars.', {
          name: example.name,
          money: formatMoney(example.price, code),
        })}
      </p>
      {fixing ? (
        <FixPrices
          currency={code}
          savedRates={savedRates}
          initialFrom={likely}
          startOpen
          onClose={(changed) => {
            setFixing(false);
            if (changed) setFixed(true);
          }}
        />
      ) : (
        <div className="count-row">
          <button
            className="link-button"
            onClick={() => {
              localStorage.setItem(HIDE_KEY, code);
              setHidden(true);
            }}
          >
            {t('Prices are right')}
          </button>
          <button className="secondary-button" onClick={() => setFixing(true)}>
            {t('Fix prices')}
          </button>
        </div>
      )}
    </div>
  );
}
