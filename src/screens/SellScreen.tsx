import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Product } from '../db/schema';
import { useCart } from '../cart/useCart';
import { formatMoney } from '../lib/money';
import { ProductCard } from '../components/ProductCard';
import { CartSheet } from '../components/CartSheet';
import { CATEGORIES } from '../lib/categories';
import { CheckoutSheet, type CheckoutChoice } from '../components/CheckoutSheet';
import { saveSale } from '../sales/saveSale';
import { useSession } from '../session/SessionContext';
import type { Shop } from '../db/schema';

const categories = ['All', ...CATEGORIES];

export function SellScreen() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  // Which panel is open: none, the cart, or the checkout (payment) step.
  const [panel, setPanel] = useState<'none' | 'cart' | 'checkout'>('none');
  const [message, setMessage] = useState('');
  const cart = useCart();
  const { staff } = useSession();
  const { data: shops } = useQuery<Shop>('SELECT * FROM shops LIMIT 1');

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

  async function finishSale(choice: CheckoutChoice) {
    // Save the sale, its items and the stock changes to the local database.
    const { change, bookChange } = await saveSale({ lines: cart.lines, total: cart.total, ...choice });
    // What is new in the book after this sale (money the client already had
    // with us and used up now is not news).
    const newInBook = bookChange - choice.clientCredit;
    setMessage(
      newInBook > 0
        ? `Sale saved · You demand ${formatMoney(newInBook)}`
        : newInBook < 0
          ? `Sale saved · Client demands ${formatMoney(-newInBook)}`
          : change
          ? `Sale saved · Give change ${formatMoney(change)}`
          : `Sale of ${formatMoney(cart.total)} saved`,
    );
    cart.clear();
    setPanel('none');
    setTimeout(() => setMessage(''), 3500);
  }

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>{shops[0]?.name ?? 'My Duka'}</h1>
        <p>Selling as {staff?.name ?? 'Owner'}</p>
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
        <button className="cart-bar" onClick={() => setPanel('cart')}>
          <span>{cart.itemCount} item{cart.itemCount === 1 ? '' : 's'}</span>
          <strong>{formatMoney(cart.total)} · View cart</strong>
        </button>
      )}

      {panel === 'cart' && (
        <CartSheet
          lines={cart.lines}
          total={cart.total}
          onAdd={(line) => cart.add(line.product)}
          onRemoveOne={(line) => cart.removeOne(line.product.id)}
          onFinish={() => setPanel('checkout')}
          onClose={() => setPanel('none')}
        />
      )}

      {panel === 'checkout' && (
        <CheckoutSheet total={cart.total} onConfirm={finishSale} onBack={() => setPanel('cart')} />
      )}

      {message && <div className="toast">{message}</div>}
    </div>
  );
}
