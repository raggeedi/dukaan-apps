import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Product } from '../db/schema';
import { formatMoney, formatShort } from '../lib/money';
import { RestockSheet } from '../components/RestockSheet';
import { ProductForm } from '../components/ProductForm';
import { isKg, lineTotal, stockText } from '../lib/units';

// A product plus how many the shop has right now.
export type ProductWithStock = Product & { on_hand: number };

export function StockScreen() {
  const [search, setSearch] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [selected, setSelected] = useState<ProductWithStock | null>(null);
  const [adding, setAdding] = useState(false);

  // Stock on hand = the sum of every stock move for that product.
  // LEFT JOIN keeps products that have no moves yet (they get 0).
  // Because useQuery watches both tables, the numbers change by themselves
  // after a sale on the Sell screen or a restock here.
  const { data: products, isLoading } = useQuery<ProductWithStock>(
    `SELECT p.*, COALESCE(SUM(m.qty_change), 0) AS on_hand
     FROM products p
     LEFT JOIN stock_moves m ON m.product_id = p.id
     WHERE p.name LIKE ?
     GROUP BY p.id
     ORDER BY on_hand <= p.low_stock_at DESC, p.name`,
    [`%${search}%`],
  );

  const isLow = (p: ProductWithStock) => p.on_hand <= (p.low_stock_at ?? 0);
  const low = products.filter(isLow);
  const lowCount = low.length;
  // "Buy soon" goes in its own box on top; the list below has the rest.
  const rest = onlyLow ? [] : products.filter((p) => !isLow(p));
  // What everything on the shelf is worth at selling price.
  const value = products.reduce((sum, p) => sum + lineTotal(Math.max(0, p.on_hand), p.price ?? 0), 0);

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>Stock</h1>
        <p>Stock value {formatShort(value)} at selling price</p>
        <div className="today two">
          <div>
            <small>Products</small>
            <strong>{products.length}</strong>
          </div>
          <div className="warn">
            <small>Buy soon</small>
            <strong>
              {lowCount} item{lowCount === 1 ? '' : 's'}
            </strong>
          </div>
        </div>
        <input
          className="search"
          type="search"
          placeholder="Search products"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </header>

      <div className="chips page-chips">
        <button className={!onlyLow ? 'chip active' : 'chip'} onClick={() => setOnlyLow(false)}>
          All
        </button>
        <button className={onlyLow ? 'chip active' : 'chip'} onClick={() => setOnlyLow(true)}>
          Buy soon ({lowCount})
        </button>
      </div>

      {isLoading && <p className="empty">Loading…</p>}
      {!isLoading && products.length === 0 && <p className="empty">No products found.</p>}

      {/* Products at or below their warning level, with a quick Restock button. */}
      {low.length > 0 && (
        <section className="buy-soon">
          <h2>Buy soon</h2>
          {low.map((p) => (
            <div className="buy-row" key={p.id}>
              <span className="product-emoji">{p.emoji ?? '📦'}</span>
              <span className="buy-row-text">
                {p.name}
                <small>{p.on_hand <= 0 ? 'None left' : `Only ${stockText(p.on_hand, p.unit)} left`}</small>
              </span>
              <button onClick={() => setSelected(p)}>Restock</button>
            </div>
          ))}
        </section>
      )}

      {rest.length > 0 && <h2 className="section-title">Everything else</h2>}
      <div className="stock-list">
        {rest.map((p) => (
          <button key={p.id} className="stock-row" onClick={() => setSelected(p)}>
            <span className="product-emoji small">{p.emoji ?? '📦'}</span>
            <span className="stock-row-text">
              <strong>{p.name}</strong>
              <span>
                {formatMoney(p.price ?? 0)}
                {isKg(p) && ' / kg'}
              </span>
            </span>
            <span className="stock-count">
              {/* "24.5" over "kg" for a kg product, "12" over "in stock" for pieces. */}
              {isKg(p) ? stockText(p.on_hand, p.unit).replace(' kg', '') : p.on_hand}
              <small>{isKg(p) ? 'kg' : 'in stock'}</small>
            </span>
          </button>
        ))}
      </div>

      <button className="cart-bar add-product-bar" onClick={() => setAdding(true)}>
        <strong>+ New product</strong>
      </button>

      {selected && <RestockSheet product={selected} onClose={() => setSelected(null)} />}
      {adding && <ProductForm onClose={() => setAdding(false)} />}
    </div>
  );
}
