import { useEffect, useRef, useState } from 'react';
import { foodName } from '../lib/foodNames';
import { staffName } from '../lib/staffName';
import { useQuery } from '@powersync/react';
import type { Product } from '../db/schema';
import type { SellProduct } from '../components/ProductCard';
import type { Cart } from '../cart/useCart';
import { formatMoney, formatShort } from '../lib/money';
import { periodStart } from '../lib/dates';
import { ProductCard } from '../components/ProductCard';
import { CartSheet } from '../components/CartSheet';
import { categoryLabel } from '../lib/categories';
import { Money } from '../components/MoneySign';
import { CheckoutSheet, type CheckoutChoice } from '../components/CheckoutSheet';
import { saveSale } from '../sales/saveSale';
import { useSession } from '../session/SessionContext';
import type { Shop } from '../db/schema';
import { BarcodeScanner } from '../components/LazyBarcodeScanner';
import { db, shopId } from '../db/database';
import { ProductForm } from '../components/ProductForm';
import { RenewReminder } from '../access/AccessScreens';
import { WeighSheet } from '../components/WeighSheet';
import { isMeasured } from '../lib/units';
import { currentAccess } from '../access/access';
import { t, tn, tWord } from '../i18n/i18n';
import { addMissingDemoPhotos, swapReplacedPhotos, todayKey } from '../restaurant/restaurantActions';
import { PriceCheck } from '../settings/PriceCheck';

// The Sell tab. A restaurant uses the same screen: the waiter taps the food the
// client wants (rice, pasta and meat by ¼, ½, ¾ or a full plate) and takes the
// money right away, from a walk-in or from a client who can owe.
// The cart is kept by App, so it stays while the cashier looks at another tab
// (a client's credit, the stock) in the middle of a sale.
export function SellScreen({ cart, restaurant = false }: { cart: Cart; restaurant?: boolean }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  // Which panel is open: none, the cart, or the checkout (payment) step.
  const [panel, setPanel] = useState<'none' | 'cart' | 'checkout'>('none');
  const [message, setMessage] = useState('');
  const [scanning, setScanning] = useState(false);
  const [adding, setAdding] = useState(false); // the New product form is open
  // A kg product waiting for "How much?" (editing = changing the weight already in the cart).
  const [weighing, setWeighing] = useState<{ product: Product; editing: boolean } | null>(null);
  // The last line taken out of the cart: close the cart, so an empty sale
  // can't be paid.
  const cartEmpty = cart.lines.length === 0;
  useEffect(() => {
    if (cartEmpty) setPanel('none');
  }, [cartEmpty]);
  const { staff, isOwner } = useSession();
  // Sample dishes from before the food photos get their photo, and dishes
  // with a food photo that has since been replaced get the new one.
  useEffect(() => {
    if (!isOwner) return;
    swapReplacedPhotos()
      .then(() => (restaurant ? addMissingDemoPhotos() : undefined))
      .catch(() => {});
  }, [restaurant, isOwner]);
  const { data: shops } = useQuery<Shop>(
    // The current shop first (right after logging in, the phone's old shop row
    // is still there for a moment, until the online one arrives).
    'SELECT * FROM shops ORDER BY id = ? DESC LIMIT 1',
    [shopId()],
  );

  // Ask the LOCAL database for products. useQuery re-runs by itself
  // whenever the products table changes, so the grid is always up to date.
  // The "?" marks are filled in, in order, from the list after the SQL.
  // on_hand (how many are left) is the sum of the product's stock moves.
  const { data: products, isLoading } = useQuery<SellProduct>(
    `SELECT p.*, COALESCE((SELECT SUM(qty_change) FROM stock_moves m WHERE m.product_id = p.id), 0) AS on_hand
     FROM products p
     WHERE (p.name LIKE ? OR p.barcode = ?)
       AND (? = 'All' OR p.category = ?)
       AND p.archived_at IS NULL
     ORDER BY p.name`,
    [`%${search}%`, search, category, category],
  );

  // The "Today" card in the header: sales today, cash taken today, and how
  // many products are running low. All read from the local database.
  const todayStart = periodStart(0);
  const { data: todayRows } = useQuery<{ sales: number; cash: number }>(
    `SELECT
       (SELECT COALESCE(SUM(total), 0) FROM sales WHERE datetime(created_at) >= ?) AS sales,
       (SELECT COALESCE(SUM(total - COALESCE(book_change, 0)), 0) FROM sales WHERE paid_by = 'cash' AND datetime(created_at) >= ?)
       + (SELECT COALESCE(SUM(-amount), 0) FROM credit_entries WHERE sale_id IS NULL AND paid_by = 'cash' AND datetime(created_at) >= ?) AS cash`,
    [todayStart, todayStart, todayStart],
  );
  const { data: lowRows } = useQuery<{ low: number }>(
    `SELECT COUNT(*) AS low FROM (
       SELECT p.id FROM products p LEFT JOIN stock_moves m ON m.product_id = p.id
       WHERE p.archived_at IS NULL
       GROUP BY p.id HAVING COALESCE(SUM(m.qty_change), 0) <= COALESCE(p.low_stock_at, 0))`,
  );
  const today = todayRows[0] ?? { sales: 0, cash: 0 };
  const lowCount = lowRows[0]?.low ?? 0;
  // A restaurant has no stock: the third box shows what clients owe from today.
  const { data: creditRows } = useQuery<{ credit: number }>(
    `SELECT COALESCE(SUM(amount), 0) AS credit FROM credit_entries
     WHERE sale_id IS NOT NULL AND amount > 0 AND datetime(created_at) >= ?`,
    [todayStart],
  );
  // The chips on top: only the categories this shop really uses (a restaurant's
  // are the groups on its Menu), so a shop never sees 14 empty tabs.
  const { data: groupRows } = useQuery<{ category: string }>(
    "SELECT DISTINCT category FROM products WHERE category IS NOT NULL AND category != '' AND archived_at IS NULL ORDER BY category",
  );
  const categories = ['All', ...groupRows.map((g) => g.category)];
  const soldOutDay = todayKey();

  // Shows a short message at the bottom for a few seconds.
  // (A new message restarts the clock, so the old one can't hide it early.)
  const messageTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  function showMessage(text: string) {
    setMessage(text);
    clearTimeout(messageTimer.current);
    messageTimer.current = setTimeout(() => setMessage(''), 3500);
  }

  // Called when the camera reads a barcode: find that product and put it in the cart.
  async function gotBarcode(code: string) {
    setScanning(false);
    const product = await db.getOptional<SellProduct>(
      `SELECT p.*, COALESCE((SELECT SUM(qty_change) FROM stock_moves m WHERE m.product_id = p.id), 0) AS on_hand
       FROM products p WHERE p.barcode = ? AND p.archived_at IS NULL`,
      [code],
    );
    if (product && isMeasured(product)) {
      setWeighing({ product, editing: false });
    } else if (product) {
      cart.add(product);
      showMessage(t('Added {name}', { name: foodName(product.name) }));
    } else {
      setSearch(code); // the grid will show "No products found"
      showMessage(t('No product has barcode {code}. Tap + New product to add it.', { code }));
    }
  }

  // Tapping a tile: a piece product goes straight in, a kg product asks how much.
  // One tap is enough: tapping a product that is already in the cart does not
  // add more. How many is changed in the cart, with − and +.
  function tapProduct(p: Product) {
    if (cart.qtyOf(p.id) > 0) {
      showMessage(t('{name} is already in the cart. Use + there for more.', { name: foodName(p.name) }));
      return;
    }
    if (isMeasured(p)) setWeighing({ product: p, editing: false });
    else cart.add(p);
  }

  // Stock of a product right now (from the grid's query), for the How much panel.
  // (A product hidden by the search box still has the stock it was added with.)
  const onHandOf = (p: Product) =>
    products.find((x) => x.id === p.id)?.on_hand ?? (p as Partial<SellProduct>).on_hand ?? 0;

  async function finishSale(choice: CheckoutChoice) {
    // Save the sale, its items and the stock changes to the local database.
    // If that fails, the cart and the checkout stay open so nothing is lost.
    let saved: Awaited<ReturnType<typeof saveSale>>;
    try {
      saved = await saveSale({
        lines: cart.lines,
        total: cart.total,
        ...choice,
        noStock: restaurant,
      });
    } catch (error) {
      console.error('The sale could not be saved:', error);
      showMessage(t('The sale was not saved. Try again.'));
      return;
    }
    const { change, bookChange } = saved;
    // What is new in the book after this sale (money the client already had
    // with us and used up now is not news).
    const newInBook = bookChange - choice.clientCredit;
    showMessage(
      newInBook > 0
        ? t('Sale saved · You demand {money}', { money: formatMoney(newInBook) })
        : newInBook < 0
          ? t('Sale saved · Client demands {money}', { money: formatMoney(-newInBook) })
          : change
            ? t('Sale saved · Give change {money}', {
                // Paid in other money: the change is given in that money too.
                money: choice.paidChange != null && choice.paidCurrency ? formatMoney(choice.paidChange, choice.paidCurrency) : formatMoney(change),
              })
            : t('Sale of {money} saved', { money: formatMoney(cart.total) }),
    );
    cart.clear();
    setPanel('none');
  }

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>{shops[0]?.name ?? t('My Shop')}</h1>
        <p>{t('Selling as {name}', { name: staff?.name ? staffName(staff.name) : t('Owner') })}</p>
        <div className="today">
          <div>
            <small>{t('Sales today')}</small>
            <strong>{formatShort(today.sales)}</strong>
          </div>
          <div>
            <small>{t('Cash in hand')}</small>
            <strong>{formatShort(today.cash)}</strong>
          </div>
          {restaurant ? (
            <div className="warn">
              <small>{t('Credit today')}</small>
              <strong>{formatShort(creditRows[0]?.credit ?? 0)}</strong>
            </div>
          ) : (
            <div className="warn">
              <small>{t('Running low')}</small>
              <strong>{tn(lowCount, '{n} item', '{n} items')}</strong>
            </div>
          )}
        </div>
        <div className="search-row">
          <input
            className="search"
            type="search"
            placeholder={restaurant ? t('Find a dish') : t('Name or barcode')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {!restaurant && (
            <button className="scan-button" onClick={() => setScanning(true)} aria-label={t('Scan barcode')}>
              📷
            </button>
          )}
        </div>
      </header>
      <RenewReminder access={currentAccess()} />
      {isOwner && <PriceCheck />}

      <div className="chips page-chips">
        {categories.map((c) => (
          <button key={c} className={c === category ? 'chip active' : 'chip'} onClick={() => setCategory(c)}>
            {c === 'All' ? tWord(c) : categoryLabel(c)}
          </button>
        ))}
      </div>

      {isLoading && <p className="empty">{t('Loading…')}</p>}
      {!isLoading && products.length === 0 && (
        <p className="empty">{restaurant ? t('No dishes yet. Add them on the Menu tab.') : t('No products found.')}</p>
      )}

      <div className="product-grid">
        {products.map((p) => (
          <ProductCard
            key={p.id}
            product={p}
            inCart={cart.qtyOf(p.id)}
            onTap={() => tapProduct(p)}
            restaurant={restaurant}
            soldOut={restaurant && p.sold_out_on === soldOutDay}
          />
        ))}
        {/* Owner only: a tile at the end of the grid to add a new product.
            (A restaurant adds dishes on the Menu tab.) */}
        {isOwner && !restaurant && (
          <button className="product-card add-tile" onClick={() => setAdding(true)}>
            <span className="product-emoji">＋</span>
            <span className="product-name">{t('New product')}</span>
          </button>
        )}
      </div>

      {/* The blue bar only shows when something is in the cart. */}
      {cart.itemCount > 0 && (
        <button className="cart-bar" onClick={() => setPanel('cart')}>
          <span>
            {tn(cart.itemCount, '{n} item', '{n} items')} · <Money amount={cart.total} size={16} />
          </span>
          <em>{t('Pay')}</em>
        </button>
      )}

      {panel === 'cart' && (
        <CartSheet
          lines={cart.lines}
          total={cart.total}
          onAdd={(line) => cart.add(line.product)}
          onRemoveOne={(line) => cart.removeOne(line.product.id)}
          onRemoveLine={(line) => cart.setQty(line.product, 0)}
          onTapWeight={(line) => setWeighing({ product: line.product, editing: true })}
          onFinish={() => setPanel('checkout')}
          onClose={() => setPanel('none')}
        />
      )}

      {panel === 'checkout' && (
        <CheckoutSheet total={cart.total} onConfirm={finishSale} onBack={() => setPanel('cart')} />
      )}

      {adding && (
        <ProductForm
          onClose={() => setAdding(false)}
          // If the search box holds a scanned barcode, put it in the form.
          initialBarcode={/^\d{6,}$/.test(search) ? search : ''}
        />
      )}

      {weighing && (
        <WeighSheet
          product={weighing.product}
          // Stock left for this sale: when adding more, what is in the cart is already taken.
          onHand={onHandOf(weighing.product) - (weighing.editing ? 0 : cart.qtyOf(weighing.product.id))}
          initialQty={weighing.editing ? cart.qtyOf(weighing.product.id) : undefined}
          onConfirm={(qty) => {
            if (weighing.editing) cart.setQty(weighing.product, qty);
            else cart.add(weighing.product, qty);
            setWeighing(null);
          }}
          onClose={() => setWeighing(null)}
          plates={restaurant}
        />
      )}

      {scanning && <BarcodeScanner onFound={gotBarcode} onClose={() => setScanning(false)} />}

      {message && <div className="toast">{message}</div>}
    </div>
  );
}
