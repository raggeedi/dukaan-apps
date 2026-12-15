import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Product } from '../db/schema';
import { formatMoney } from '../lib/money';
import { RestockSheet } from '../components/RestockSheet';
import { ProductForm } from '../components/ProductForm';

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
  const lowCount = products.filter(isLow).length;
  const shown = onlyLow ? products.filter(isLow) : products;

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>Stock</h1>
        <p>
          {products.length} products · {lowCount} running low
        </p>
        <input
          className="search"
          type="search"
          placeholder="Search products"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="chips">
          <button className={!onlyLow ? 'chip active' : 'chip'} onClick={() => setOnlyLow(false)}>
            All
          </button>
          <button className={onlyLow ? 'chip active' : 'chip'} onClick={() => setOnlyLow(true)}>
            Running low ({lowCount})
          </button>
        </div>
      </header>

      {isLoading && <p className="empty">Loading…</p>}
      {!isLoading && shown.length === 0 && <p className="empty">No products found.</p>}

      <div className="stock-list">
        {shown.map((p) => (
          <button key={p.id} className="stock-row" onClick={() => setSelected(p)}>
            <span className="product-emoji small">{p.emoji ?? '📦'}</span>
            <span className="stock-row-text">
              <strong>{p.name}</strong>
              <span>{formatMoney(p.price ?? 0)}</span>
            </span>
            {/* Red when low, so the shopkeeper sees what to buy next.
                It can even go below 0 if two phones sold the last one offline. */}
            <span className={isLow(p) ? 'stock-count low' : 'stock-count'}>
              {p.on_hand}
              <small>{isLow(p) ? 'low' : 'in stock'}</small>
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
