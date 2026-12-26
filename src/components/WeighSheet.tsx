import { useState } from 'react';
import { foodName } from '../lib/foodNames';
import type { Product } from '../db/schema';
import { formatMoney, fromMinor, moneyInputMode, moneyNumber, toMinor, typedMoney } from '../lib/money';
import { MoneySign } from './MoneySign';
import { ProductPic } from './ProductPic';
import { qtyForMoney, measureNice, measureText, moreThan, lineTotal, roundQty, unitWord } from '../lib/units';
import type { Text } from '../i18n/i18n';
import { t } from '../i18n/i18n';

type Props = {
  product: Product;
  onHand: number; // kg in stock now (before this cart)
  initialQty?: number; // the weight already in the cart, when changing it
  onConfirm: (qty: number) => void;
  onClose: () => void;
  plates?: boolean; // a restaurant: plates of food, no stock
  // A meat shop: no stock. Marks the meat finished; with an amount picked, that
  // is the last of it, so it goes in the cart first (qty, 0 = nothing).
  onFinished?: (qty: number) => void;
};

// Quick weights most buyers ask for.
const QUICK = [0.25, 0.5, 1, 2, 0.75, 1.5, 5, 10];
// Quick plates in a restaurant: a quarter, half, three quarters, full plate and more.
const QUICK_PLATES = [0.25, 0.5, 1, 2, 0.75, 1.5, 3, 4];
// Quick lengths for cloth and carpet (metres or yards).
const QUICK_LENGTHS = [0.5, 1, 2, 3, 4, 5, 10, 20];

// Shows a number without extra zeros: 0.5 → "0.5", 0.3333 → "0.333".
const plain = (n: number) => String(Number(n.toFixed(3)));

// "How much?" for a product sold by weight or length: pick a quick amount,
// type the kg (or metres, yards, litres), or type the money the buyer gives
// ("1,000 of rice") and the app works out how much.
export function WeighSheet({ product, onHand, initialQty, onConfirm, onClose, plates = false, onFinished }: Props) {
  const price = product.price ?? 0;
  const unit = product.unit;
  const length = unit === 'metre' || unit === 'yard';
  const [kg, setKg] = useState(initialQty ? plain(initialQty) : '');
  const [money, setMoney] = useState(initialQty ? fromMinor(lineTotal(initialQty, price)) : '');

  // The weight that will go in the cart. When money was typed we keep
  // 8 decimals (1,000 at 3,000/kg = 0.33333333 kg) so the line comes to 1,000 exactly.
  const [fromMoney, setFromMoney] = useState(false);
  // Until something is typed or tapped, it stays exactly what the cart has:
  // the box shows 0.333, and 0.333 of 3,000 would be 999.
  const [touched, setTouched] = useState(false);
  const qty = !touched && initialQty ? initialQty : fromMoney ? qtyForMoney(toMinor(money), price) : roundQty(Number(kg) || 0);
  const total = lineTotal(qty, price);

  function pickKg(value: string) {
    setTouched(true);
    setFromMoney(false);
    setKg(value);
    const q = roundQty(Number(value) || 0);
    setMoney(q > 0 ? fromMinor(lineTotal(q, price)) : '');
  }

  function typeMoney(value: string) {
    setTouched(true);
    setFromMoney(true);
    setMoney(value);
    const q = qtyForMoney(toMinor(value), price);
    setKg(q > 0 ? plain(q) : '');
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2 className="with-pic">
            <ProductPic product={product} className="product-emoji tiny" /> {foodName(product.name)}
          </h2>
          <button className="link-button" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>
        <p className="sheet-note">
          {plates
            ? t('{money} for a full plate', { money: formatMoney(price) })
            : onFinished
              ? t('{money} per {unit}', { money: formatMoney(price), unit: unitWord(1, unit) })
              : t('{money} per {unit} · {qty} in stock', {
                money: formatMoney(price),
                unit: unitWord(1, unit),
                qty: measureText(Math.max(0, onHand), unit),
              })}
        </p>

        <h3>{length ? t(unit === 'yard' ? 'How many yards?' : 'How many metres?') : t('How much?')}</h3>
        <div className="kg-chips">
          {(plates ? QUICK_PLATES : length ? QUICK_LENGTHS : QUICK).map((q) => (
            <button key={q} className={!fromMoney && qty === q ? 'active' : ''} onClick={() => pickKg(String(q))}>
              {length ? measureNice(q, unit).split(' ')[0] : measureNice(q, unit)}
              <small>{moneyNumber(lineTotal(q, price))}</small>
            </button>
          ))}
        </div>

        {/* A restaurant picks a plate size; only a shop types a weight. */}
        {!plates && (
          <>
            <p className="or">{t(typeHint(unit))}</p>
            <label className="big-box">
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min={0}
                placeholder="0"
                value={kg}
                onChange={(e) => pickKg(e.target.value)}
                aria-label={t(typeHint(unit))}
              />
              <em>{unitWord(2, unit)}</em>
            </label>
          </>
        )}

        <p className="or">{t('or the money the buyer gives')}</p>
        <label className="big-box">
          <em>
            <MoneySign />
          </em>
          <input
            type="number"
            inputMode={moneyInputMode()}
            step="any"
            min={0}
            placeholder="0"
            value={money}
            onChange={(e) => typeMoney(typedMoney(e.target.value))}
            aria-label={t('Money')}
          />
        </label>

        {!plates && !onFinished && moreThan(qty, onHand) && qty > 0 && (
          <p className="form-warning">
            {t('That is more than the {qty} in stock.', {
              qty: measureText(Math.max(0, onHand), unit),
            })}
          </p>
        )}

        {onFinished && (
          <button className="secondary-button danger-text" onClick={() => onFinished(qty)}>
            {qty > 0 ? t('This {qty} is the last: mark finished', { qty: measureNice(qty, unit) }) : t('Nothing left: mark finished')}
          </button>
        )}
        <button className="primary-button" disabled={qty <= 0} onClick={() => onConfirm(qty)}>
          {qty > 0 ? `${initialQty ? t('Set') : t('Add')} ${measureNice(qty, unit)} · ${formatMoney(total)}` : t('Pick how much')}
        </button>
      </div>
    </div>
  );
}

// The line above the box where the amount is typed.
function typeHint(unit: string | null): Text {
  if (unit === 'metre') return 'or type the metres';
  if (unit === 'yard') return 'or type the yards';
  if (unit === 'litre') return 'or type the litres';
  return 'or type the weight';
}
