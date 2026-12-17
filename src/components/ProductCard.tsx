import type { Product } from '../db/schema';
import { formatMoney } from '../lib/money';
import { isKg, qtyNice, roundQty, stockText } from '../lib/units';

// A product plus how many the shop has right now.
export type SellProduct = Product & { on_hand: number };

type Props = {
  product: SellProduct;
  inCart: number; // how many (or how many kg) of this product are already in the cart
  onTap: () => void;
  onRemove: () => void; // the × on a tile that is in the cart
};

// One tile in the product grid. Tapping it adds the product to the cart
// (for a kg product it first asks how much). Once it is in the cart, a small
// × in the corner takes it out again: one piece at a time, or the whole weight.
export function ProductCard({ product, inCart, onTap, onRemove }: Props) {
  const left = roundQty(product.on_hand - inCart); // what is left on the shelf after this cart
  const low = left <= (product.low_stock_at ?? 0);
  const kg = isKg(product);
  const leftText = stockText(left, product.unit);
  return (
    // The × is a separate button next to the tile (a button can't sit inside another button).
    <div className="product-card-wrap">
      <button className="product-card" onClick={onTap}>
        {inCart > 0 && <span className="in-cart-badge">{qtyNice(inCart, product.unit)}</span>}
        <span className="product-emoji">{product.emoji ?? '📦'}</span>
        <span className="product-name">{product.name}</span>
        {/* The price sits on a coloured label so it is easy to spot. */}
        <span className="product-price">
          {formatMoney(product.price ?? 0)}
          {kg && ' / kg'}
        </span>
        <span className={low ? 'product-left low' : 'product-left'}>
          {left <= 0 ? 'None left' : low ? `Only ${leftText} left` : `${leftText} in stock`}
        </span>
      </button>
      {inCart > 0 && (
        <button
          className="remove-from-cart"
          onClick={onRemove}
          aria-label={kg ? `Remove ${product.name} from the cart` : `Remove one ${product.name}`}
        >
          ×
        </button>
      )}
    </div>
  );
}
