import type { Product } from '../db/schema';
import { foodName } from '../lib/foodNames';
import { Money } from './MoneySign';
import { ProductPic } from './ProductPic';
import { isMeasured, qtyNice, roundQty, stockText, unitWord } from '../lib/units';
import { t } from '../i18n/i18n';

// A product plus how many the shop has right now.
export type SellProduct = Product & { on_hand: number };

type Props = {
  product: SellProduct;
  inCart: number; // how many (or how many kg) of this product are already in the cart
  onTap: () => void;
  restaurant?: boolean; // a restaurant has no stock: no "in stock" line, but "Sold out" from the Menu
  soldOut?: boolean;
};

// One tile in the product grid. Tapping it adds the product to the cart
// (for a kg product it first asks how much).
export function ProductCard({ product, inCart, onTap, restaurant = false, soldOut = false }: Props) {
  const left = roundQty(product.on_hand - inCart); // what is left on the shelf after this cart
  const low = left <= (product.low_stock_at ?? 0);
  const kg = isMeasured(product);
  const leftText = stockText(left, product.unit);
  return (
    <button className={soldOut ? 'product-card sold-out' : 'product-card'} onClick={onTap} disabled={soldOut}>
      {soldOut && <span className="sold-out-tag">{t('Sold out')}</span>}
      {inCart > 0 && <span className="in-cart-badge">{qtyNice(inCart, product.unit)}</span>}
      <ProductPic product={product} />
      <span className="product-name">{foodName(product.name)}</span>
      {/* The price sits on a coloured label so it is easy to spot. */}
      <span className="product-price">
        <Money amount={product.price ?? 0} size={14} />
        {kg && !restaurant && ` / ${unitWord(1, product.unit)}`}
      </span>
      {!restaurant && (
        <span className={low ? 'product-left low' : 'product-left'}>
          {left <= 0 ? t('None left') : low ? t('Only {qty} left', { qty: leftText }) : t('{qty} in stock', { qty: leftText })}
        </span>
      )}
    </button>
  );
}
