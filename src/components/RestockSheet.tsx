import { useState } from 'react';
import type { ProductWithStock } from '../screens/StockScreen';
import { addStockMove, setCostPrice } from '../stock/stockActions';
import { useSession } from '../session/SessionContext';
import { isKg, kgText, roundQty } from '../lib/units';
import { t } from '../i18n/i18n';

type Props = { product: ProductWithStock; onClose: () => void };

// The panel that opens when you tap a product on the Stock screen.
// Two jobs: add a delivery, or fix the number after counting the shelf.
// For a kg product both are in kg (a 50 kg sack, or 23.75 kg after weighing).
export function RestockSheet({ product, onClose }: Props) {
  const kg = isKg(product);
  // Kept as text so a weight like "12.5" can be typed.
  const [arrived, setArrived] = useState(kg ? '50' : '1');
  const { isOwner } = useSession(); // only the owner sees buying prices
  const [counted, setCounted] = useState('');
  const [cost, setCost] = useState(product.cost_price != null ? String(product.cost_price) : '');

  // Pieces are whole numbers; kg can be a fraction.
  const toQty = (text: string) => (kg ? roundQty(Number(text) || 0) : Math.round(Number(text) || 0));
  const arrivedQty = Math.max(0, toQty(arrived));
  const show = (qty: number) => (kg ? kgText(qty) : String(qty));

  async function addDelivery() {
    await addStockMove(product.id, arrivedQty, 'restock');
    onClose();
  }

  async function fixCount() {
    // We never overwrite the old number. We add the difference instead:
    // app says 10, shelf has 8, so we add a row of -2.
    const difference = toQty(counted) - product.on_hand;
    await addStockMove(product.id, difference, 'adjust');
    onClose();
  }

  async function saveCost() {
    await setCostPrice(product.id, Math.round(Number(cost)));
    onClose();
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>
            {product.emoji} {product.name}
          </h2>
          <button className="link-button" onClick={onClose}>
            {t('Close')}
          </button>
        </div>
        <p className="sheet-note">
          {t('In stock now:')} <strong>{show(product.on_hand)}</strong>
        </p>

        <h3>{kg ? t('New delivery (kg)') : t('New delivery')}</h3>
        <div className="stepper">
          <button onClick={() => setArrived(String(Math.max(kg ? 0 : 1, arrivedQty - 1)))} aria-label={t('One less')}>
            −
          </button>
          <input
            type="number"
            inputMode={kg ? 'decimal' : 'numeric'}
            step="any"
            min={0}
            value={arrived}
            onChange={(e) => setArrived(e.target.value)}
          />
          {kg && <span className="unit-tag">kg</span>}
          <button onClick={() => setArrived(String(arrivedQty + 1))} aria-label={t('One more')}>
            +
          </button>
        </div>
        <button className="primary-button" disabled={arrivedQty <= 0} onClick={addDelivery}>
          {t('Add {qty} to stock', { qty: show(arrivedQty) })}
        </button>

        <h3>{kg ? t('Weighed what is left?') : t('Counted the shelf?')}</h3>
        <div className="count-row">
          <input
            type="number"
            inputMode={kg ? 'decimal' : 'numeric'}
            step="any"
            placeholder={kg ? t('Weight in kg') : t('Real count')}
            value={counted}
            onChange={(e) => setCounted(e.target.value)}
          />
          <button className="secondary-button" disabled={counted === ''} onClick={fixCount}>
            {kg ? t('Set weight') : t('Set count')}
          </button>
        </div>

        {isOwner && <h3>{t('Buying price (for profit)')}</h3>}
        {isOwner && (
          <div className="count-row">
            <input
              type="number"
              inputMode="numeric"
              placeholder={kg ? t('What you pay for 1 kg') : t('What you pay for one')}
              value={cost}
              onChange={(e) => setCost(e.target.value)}
            />
            <button className="secondary-button" disabled={cost === ''} onClick={saveCost}>
              {t('Save')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
