import type { CartLine } from '../cart/useCart';
import { formatMoney } from '../lib/money';

type Props = {
  lines: CartLine[];
  total: number;
  onAdd: (line: CartLine) => void;
  onRemoveOne: (line: CartLine) => void;
  onFinish: () => void;
  onClose: () => void;
};

// The panel that slides up from the bottom and lists what is in the cart.
export function CartSheet({ lines, total, onAdd, onRemoveOne, onFinish, onClose }: Props) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      {/* stopPropagation: a tap inside the sheet should not close it */}
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>Cart</h2>
          <button className="link-button" onClick={onClose}>Close</button>
        </div>

        {lines.map((line) => (
          <div className="cart-line" key={line.product.id}>
            <span className="cart-line-name">
              {line.product.emoji} {line.product.name}
            </span>
            <div className="qty-controls">
              <button onClick={() => onRemoveOne(line)} aria-label="Remove one">−</button>
              <span>{line.qty}</span>
              <button onClick={() => onAdd(line)} aria-label="Add one">+</button>
            </div>
            <span className="cart-line-total">
              {formatMoney(line.qty * (line.product.price ?? 0))}
            </span>
          </div>
        ))}

        <div className="cart-total">
          <span>Total</span>
          <strong>{formatMoney(total)}</strong>
        </div>
        <button className="primary-button" onClick={onFinish}>
          Next: payment
        </button>
      </div>
    </div>
  );
}
