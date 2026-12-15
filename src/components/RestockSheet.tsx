import { useState } from 'react';
import type { ProductWithStock } from '../screens/StockScreen';
import { addStockMove, setCostPrice } from '../stock/stockActions';
import { useSession } from '../session/SessionContext';

type Props = { product: ProductWithStock; onClose: () => void };

// The panel that opens when you tap a product on the Stock screen.
// Two jobs: add a delivery, or fix the number after counting the shelf.
export function RestockSheet({ product, onClose }: Props) {
  const [arrived, setArrived] = useState(1);
  const { isOwner } = useSession(); // only the owner sees buying prices
  const [counted, setCounted] = useState('');
  const [cost, setCost] = useState(product.cost_price != null ? String(product.cost_price) : '');

  async function addDelivery() {
    await addStockMove(product.id, arrived, 'restock');
    onClose();
  }

  async function fixCount() {
    // We never overwrite the old number. We add the difference instead:
    // app says 10, shelf has 8, so we add a row of -2.
    const difference = Number(counted) - product.on_hand;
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
            Close
          </button>
        </div>
        <p className="sheet-note">
          In stock now: <strong>{product.on_hand}</strong>
        </p>

        <h3>New delivery</h3>
        <div className="stepper">
          <button onClick={() => setArrived(Math.max(1, arrived - 1))} aria-label="One less">
            −
          </button>
          <input
            type="number"
            inputMode="numeric"
            min={1}
            value={arrived}
            onChange={(e) => setArrived(Math.max(1, Number(e.target.value) || 1))}
          />
          <button onClick={() => setArrived(arrived + 1)} aria-label="One more">
            +
          </button>
        </div>
        <button className="primary-button" onClick={addDelivery}>
          Add {arrived} to stock
        </button>

        <h3>Counted the shelf?</h3>
        <div className="count-row">
          <input
            type="number"
            inputMode="numeric"
            placeholder="Real count"
            value={counted}
            onChange={(e) => setCounted(e.target.value)}
          />
          <button className="secondary-button" disabled={counted === ''} onClick={fixCount}>
            Set count
          </button>
        </div>

        {isOwner && <h3>Buying price (for profit)</h3>}
        {isOwner && (
          <div className="count-row">
            <input
              type="number"
              inputMode="numeric"
              placeholder="What you pay for one"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
            />
            <button className="secondary-button" disabled={cost === ''} onClick={saveCost}>
              Save
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
