import type { Product } from "../db/schema";
import { formatMoney } from "../lib/money";

// A product plus how many the shop has right now.
export type SellProduct = Product & { on_hand: number };

type Props = {
  product: SellProduct;
  inCart: number; // how many of this product are already in the cart
  onTap: () => void;
};

// One tile in the product grid. Tapping it adds the product to the cart.
export function ProductCard({ product, inCart, onTap }: Props) {
  const left = product.on_hand - inCart; // what is left on the shelf after this cart
  const low = left <= (product.low_stock_at ?? 0);
  return (
    <button className="product-card" onClick={onTap}>
      {inCart > 0 && <span className="in-cart-badge">{inCart}</span>}
      <span className="product-emoji">{product.emoji ?? "📦"}</span>
      <span className="product-name">{product.name}</span>
      {/* The price sits on a coloured label so it is easy to spot. */}
      <span className="product-price">{formatMoney(product.price ?? 0)}</span>
      <span className={low ? "product-left low" : "product-left"}>
        {left <= 0
          ? "None left"
          : low
            ? `Only ${left} left`
            : `${left} in stock`}
      </span>
    </button>
  );
}
