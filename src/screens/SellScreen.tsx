import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Product } from '../db/schema';
import { useCart } from '../cart/useCart';
import { formatMoney } from '../lib/money';
import { ProductCard } from '../components/ProductCard';
import { CartSheet } from '../components/CartSheet';
import { CATEGORIES } from '../lib/categories';
import { removeSoldStock } from '../stock/stockActions';

const categories = ['All', ...CATEGORIES];

export function SellScreen() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [cartOpen, setCartOpen] = useState(false);
  const [message, setMessage] = useState('');
  const cart = useCart();

  // Ask the LOCAL database for products. useQuery re-runs by itself
  // whenever the products table changes, so the grid is always up to date.
  // The "?" marks are filled in, in order, from the list after the SQL.
  const { data: products, isLoading } = useQuery<Product>(
    `SELECT * FROM products
     WHERE (name LIKE ? OR barcode = ?)
       AND (? = 'All' OR category = ?)
     ORDER BY name`,
    [`%${search}%`, search, category, category],
  );

  async function finishSale() {
    // Take the sold items out of stock. Saving the sale itself (sales and
    // sale_items rows) comes with the Report screen.
    await removeSoldStock(cart.lines);
    setMessage(`Sale of ${formatMoney(cart.total)} finished`);
    cart.clear();
    setCartOpen(false);
    setTimeout(() => setMessage(''), 2500);
  }

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>My Duka</h1>
        <p>Selling as Owner</p>
        <input
          className="search"
          type="search"
          placeholder="Name or barcode"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="chips">
          {categories.map((c) => (
            <button
              key={c}
              className={c === category ? 'chip active' : 'chip'}
              onClick={() => setCategory(c)}
            >
              {c}
            </button>
          ))}
        </div>
      </header>

      {isLoading && <p className="empty">Loading…</p>}
      {!isLoading && products.length === 0 && <p className="empty">No products found.</p>}

      <div className="product-grid">
        {products.map((p) => (
          <ProductCard key={p.id} product={p} inCart={cart.qtyOf(p.id)} onTap={() => cart.add(p)} />
        ))}
      </div>

      {/* The blue bar only shows when something is in the cart. */}
      {cart.itemCount > 0 && (
        <button className="cart-bar" onClick={() => setCartOpen(true)}>
          <span>{cart.itemCount} item{cart.itemCount === 1 ? '' : 's'}</span>
          <strong>{formatMoney(cart.total)} · View cart</strong>
        </button>
      )}

      {cartOpen && (
        <CartSheet
          lines={cart.lines}
          total={cart.total}
          onAdd={(line) => cart.add(line.product)}
          onRemoveOne={(line) => cart.removeOne(line.product.id)}
          onFinish={finishSale}
          onClose={() => setCartOpen(false)}
        />
      )}

      {message && <div className="toast">{message}</div>}
    </div>
  );
}
