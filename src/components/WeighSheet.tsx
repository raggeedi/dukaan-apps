import { useState } from 'react';
import type { Product } from '../db/schema';
import { currencyCode, formatMoney } from '../lib/money';
import { kgForMoney, kgNice, kgText, lineTotal, roundQty } from '../lib/units';

type Props = {
  product: Product;
  onHand: number; // kg in stock now (before this cart)
  initialQty?: number; // the weight already in the cart, when changing it
  onConfirm: (qty: number) => void;
  onClose: () => void;
};

// Quick weights most buyers ask for.
const QUICK = [0.25, 0.5, 1, 2, 0.75, 1.5, 5, 10];

// Shows a number without extra zeros: 0.5 → "0.5", 0.3333 → "0.333".
const plain = (n: number) => String(Number(n.toFixed(3)));

// "How much?" for a product sold by weight: pick a quick weight, type the kg,
// or type the money the buyer gives ("1,000 of rice") and the app works out the kg.
export function WeighSheet({ product, onHand, initialQty, onConfirm, onClose }: Props) {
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
            Cancel
          </button>
        </div>
        <p className="sheet-note">
          {formatMoney(price)} per kg · {kgText(Math.max(0, onHand))} in stock
        </p>

        <h3>How much?</h3>
        <div className="kg-chips">
          {QUICK.map((q) => (
            <button key={q} className={!fromMoney && qty === q ? 'active' : ''} onClick={() => pickKg(String(q))}>
              {kgNice(q)}
              <small>{lineTotal(q, price).toLocaleString('en-US')}</small>
            </button>
          ))}
        </div>

        <p className="or">or type the weight</p>
        <label className="big-box">
          <input
            type="number"
            inputMode="decimal"
            step="any"
            min={0}
            placeholder="0"
            value={kg}
            onChange={(e) => pickKg(e.target.value)}
            aria-label="Weight in kg"
          />
          <em>kg</em>
        </label>

        <p className="or">or the money the buyer gives</p>
        <label className="big-box">
          <em>{currencyCode()}</em>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            placeholder="0"
            value={money}
            onChange={(e) => typeMoney(e.target.value)}
            aria-label="Money"
          />
        </label>

        {qty > onHand && qty > 0 && <p className="form-warning">That is more than the {kgText(Math.max(0, onHand))} in stock.</p>}

        <button className="primary-button" disabled={qty <= 0} onClick={() => onConfirm(qty)}>
          {qty > 0
            ? `${initialQty ? 'Set' : 'Add'} ${kgNice(qty)} · ${formatMoney(total)}`
            : 'Pick how much'}
        </button>
      </div>
    </div>
  );
}
