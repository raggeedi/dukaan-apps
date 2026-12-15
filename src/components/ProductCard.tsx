import type { Product } from '../db/schema';
import { formatMoney } from '../lib/money';

type Props = {
  product: Product;
  inCart: number; // how many of this product are already in the cart
  onTap: () => void;
};

// One tile in the product grid. Tapping it adds the product to the cart.
export function ProductCard({ product, inCart, onTap }: Props) {
  return (
    <button className="product-card" onClick={onTap}>
      {inCart > 0 && <span className="in-cart-badge">{inCart}</span>}
      <span className="product-emoji">{product.emoji ?? '📦'}</span>
      <span className="product-name">{product.name}</span>
      <span className="product-price">{formatMoney(product.price ?? 0)}</span>
    </button>
  );
}
