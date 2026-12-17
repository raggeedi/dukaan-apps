import { useState } from 'react';
import type { Product } from '../db/schema';
import { currencyCode, formatMoney } from '../lib/money';
import { kgForMoney, kgNice, kgText, lineTotal, roundQty, unitWord } from '../lib/units';
import { t } from '../i18n/i18n';

type Props = {
  product: Product;
  onHand: number; // kg in stock now (before this cart)
  initialQty?: number; // the weight already in the cart, when changing it
  onConfirm: (qty: number) => void;
  onClose: () => void;
  plates?: boolean; // a restaurant: plates of food, no stock
};

// Quick weights most buyers ask for.
const QUICK = [0.25, 0.5, 1, 2, 0.75, 1.5, 5, 10];
// Quick plates in a restaurant: a quarter, half, three quarters, full plate and more.
const QUICK_PLATES = [0.25, 0.5, 1, 2, 0.75, 1.5, 3, 4];

// Shows a number without extra zeros: 0.5 → "0.5", 0.3333 → "0.333".
const plain = (n: number) => String(Number(n.toFixed(3)));

// "How much?" for a product sold by weight: pick a quick weight, type the kg,
// or type the money the buyer gives ("1,000 of rice") and the app works out the kg.
export function WeighSheet({ product, onHand, initialQty, onConfirm, onClose, plates = false }: Props) {
  const price = product.price ?? 0;
  const [kg, setKg] = useState(initialQty ? plain(initialQty) : '');
  const [money, setMoney] = useState(initialQty ? String(lineTotal(initialQty, price)) : '');

  // The weight that will go in the cart. When money was typed we keep the full
  // 4 decimals (1,000 at 3,000/kg = 0.3333 kg) so the line comes to 1,000 exactly.
  const [fromMoney, setFromMoney] = useState(false);
  const qty = fromMoney ? kgForMoney(Number(money) || 0, price) : roundQty(Number(kg) || 0);
  const total = lineTotal(qty, price);

  function pickKg(value: string) {
    setFromMoney(false);
    setKg(value);
    const q = roundQty(Number(value) || 0);
    setMoney(q > 0 ? String(lineTotal(q, price)) : '');
  }

  function typeMoney(value: string) {
    setFromMoney(true);
    setMoney(value);
    const q = kgForMoney(Number(value) || 0, price);
    setKg(q > 0 ? plain(q) : '');
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>
            {product.emoji} {product.name}
          </h2>
          <button className="link-button" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>
        <p className="sheet-note">
          {plates
            ? t('{money} for a full plate', { money: formatMoney(price) })
            : t('{money} per kg · {qty} in stock', {
                money: formatMoney(price),
                qty: kgText(Math.max(0, onHand)),
              })}
        </p>

        <h3>{t('How much?')}</h3>
        <div className="kg-chips">
          {(plates ? QUICK_PLATES : QUICK).map((q) => (
            <button key={q} className={!fromMoney && qty === q ? 'active' : ''} onClick={() => pickKg(String(q))}>
              {kgNice(q)}
              <small>{lineTotal(q, price).toLocaleString('en-US')}</small>
            </button>
          ))}
        </div>

        {/* A restaurant picks a plate size; only a shop types a weight. */}
        {!plates && (
          <>
            <p className="or">{t('or type the weight')}</p>
            <label className="big-box">
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min={0}
                placeholder="0"
                value={kg}
                onChange={(e) => pickKg(e.target.value)}
                aria-label={t('Weight in kg')}
              />
              <em>{unitWord()}</em>
            </label>
          </>
        )}

        <p className="or">{t('or the money the buyer gives')}</p>
        <label className="big-box">
          <em>{currencyCode()}</em>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="0"
            value={money}
            onChange={(e) => typeMoney(e.target.value)}
            aria-label={t('Money')}
          />
        </label>

        {!plates && qty > onHand && qty > 0 && (
          <p className="form-warning">
            {t('That is more than the {qty} in stock.', {
              qty: kgText(Math.max(0, onHand)),
            })}
          </p>
        )}

        <button className="primary-button" disabled={qty <= 0} onClick={() => onConfirm(qty)}>
          {qty > 0 ? `${initialQty ? t('Set') : t('Add')} ${kgNice(qty)} · ${formatMoney(total)}` : t('Pick how much')}
        </button>
      </div>
    </div>
  );
}
