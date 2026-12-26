import { useEffect, useRef, useState } from 'react';
import { foodName, foodNameSql } from '../lib/foodNames';
import { staffName } from '../lib/staffName';
import { useQuery, useStatus } from '@powersync/react';
import { StartList } from '../meat/StartList';
import { BackSheet } from '../meat/MeatScreen';
import { hasStock, isCounted, isFinished, sellsWithoutStock, setFinished } from '../meat/noStock';
import { isMeatShop, savedSells, type Sells } from '../lib/meat';
import type { Product } from '../db/schema';
import type { SellProduct } from '../components/ProductCard';
import { newSaleId, type Cart, type CartLine } from '../cart/useCart';
import { FitMoney } from '../components/FitMoney';
import { currencyCode, formatMoney } from '../lib/money';
import { createdSince, periodStart } from '../lib/dates';
import { GrowingList } from '../components/GrowingList';
import { ProductCard } from '../components/ProductCard';
import { CartSheet } from '../components/CartSheet';
import { categoryLabel } from '../lib/categories';
import { Money } from '../components/MoneySign';
import { CheckoutSheet, type CheckoutChoice } from '../components/CheckoutSheet';
import { ReceiptSheet } from '../receipts/ReceiptSheet';
import { useScannerKeys } from '../lib/useScannerKeys';
import { sameBarcodes } from '../lib/barcodeNames';
import { onScan } from '../lib/scanGuard';
import { useBusy } from '../lib/useBusy';
import { saveSale } from '../sales/saveSale';
import { useSession } from '../session/SessionContext';
import type { Shop } from '../db/schema';
import { BarcodeScanner } from '../components/LazyBarcodeScanner';
import { db, isOnlineShop, shopId } from '../db/database';
import { NewProduct } from '../components/NewProduct';
import { RenewReminder, WrongClock } from '../access/AccessScreens';
import { WeighSheet } from '../components/WeighSheet';
import { ON_HAND, STOCK_JOIN, isMeasured, onHandSql } from '../lib/units';
import { currentAccess } from '../access/access';
import { getLang, t, tn, tWord } from '../i18n/i18n';
import { addMissingDemoPhotos, swapReplacedPhotos, todayKey } from '../restaurant/restaurantActions';
import { PriceCheck } from '../settings/PriceCheck';
import { OrderScreen, SaveOrderSheet, WaitingList, WaitingStrip } from '../restaurant/PayLater';
import { OrderChangedError, OrderClosedError, addToOrder, orderCartLines, orderPayment } from '../restaurant/orderActions';
import { lineTotal } from '../lib/units';
import { reportError } from '../lib/errorReports';
import { USED_CREDIT } from '../sales/saleMoney';
import { ADDING_KEY, keepCart } from '../cart/keptCart';

// The open order that "Add more dishes" is adding to.
type AddingTo = { id: string; name: string };
function savedAdding(hasDishes: boolean): AddingTo | null {
  // Left with an empty cart: forget it, so later dishes can't land on that table.
  if (!hasDishes) sessionStorage.removeItem(ADDING_KEY);
  try {
    const order = JSON.parse(sessionStorage.getItem(ADDING_KEY) ?? 'null') as AddingTo | null;
    return order?.id ? order : null;
  } catch {
    return null;
  }
}

// The Sell tab. A restaurant uses the same screen: the waiter taps the food the
// client wants (rice, pasta and meat by ¼, ½, ¾ or a full plate) and takes the
// money right away, from a walk-in or from a client who can owe. Or saves the
// order to be paid later, when the food has come (restaurant/PayLater.tsx).
// The cart is kept by App, so it stays while the cashier looks at another tab
// (a client's credit, the stock) in the middle of a sale.
export function SellScreen({ cart, restaurant = false, onOpenMenu }: { cart: Cart; restaurant?: boolean; onOpenMenu?: () => void }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  // Which panel is open: none, the cart, or the checkout (payment) step.
  const [panel, setPanel] = useState<'none' | 'cart' | 'checkout'>('none');
  const [message, setMessage] = useState('');
  const [scanning, setScanning] = useState(false);
  const [newCode, setNewCode] = useState(''); // a scanned barcode that no product has yet
  const [adding, setAdding] = useState(false); // the New product form is open
  // A kg product waiting for "How much?" (editing = changing the weight already in the cart).
  const [bringBack, setBringBack] = useState<Product | null>(null); // a finished meat that was tapped
  const [weighing, setWeighing] = useState<{ product: Product; editing: boolean } | null>(null);
  // Pay later (restaurant): the Waiting to pay list or one order instead of
  // the menu, the "who is it for" sheet, an order being paid, and the order
  // that "Add more dishes" is adding to.
  const [orderView, setOrderView] = useState<null | 'list' | { id: string }>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const [payingOrder, setPayingOrder] = useState<{ id: string; lines: CartLine[]; total: number } | null>(null);
  // Remembered with the cart: after a look at another tab, the dishes in the
  // cart still go to that table's order.
  const [addingTo, setAddingToState] = useState(() => savedAdding(cart.lines.length > 0));
  function setAddingTo(order: AddingTo | null) {
    setAddingToState(order);
    if (order) sessionStorage.setItem(ADDING_KEY, JSON.stringify(order));
    else sessionStorage.removeItem(ADDING_KEY);
    keepCart();
  }
  const addingBusy = useBusy(); // a double tap must not put the dishes on the order twice
  const [receiptFor, setReceiptFor] = useState<{ saleId: string; how: 'print' | 'whatsapp' } | null>(null);
  // A new page (the list, an order, the menu for adding) starts at the top.
  const page = orderView === null ? (addingTo ? `add-${addingTo.id}` : 'menu') : orderView === 'list' ? 'list' : orderView.id;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [page]);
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
    `SELECT p.*, ${ON_HAND} AS on_hand
     FROM products p ${STOCK_JOIN}
     WHERE (p.name LIKE ? OR ${foodNameSql('p.name')} LIKE ? OR p.barcode IN (?, ?, ?, ?))
       AND (? = 'All' OR p.category = ?)
       AND p.archived_at IS NULL
     ORDER BY p.name`,
    // Trimmed: a phone's keyboard adds a space after a word it finishes ("Bread ").
    // The name as shown too: "Digir" finds Beans when the app is in Somali.
    [`%${search.trim()}%`, `%${search.trim()}%`, ...sameBarcodes(search), category, category],
  );

  // The "Today" card in the header: sales today, cash taken today, and how
  // many products are running low. All read from the local database.
  const todayStart = periodStart(0);
  const { data: todayRows } = useQuery<{ sales: number; cash: number }>(
    `SELECT
       (SELECT COALESCE(SUM(total), 0) FROM sales WHERE ${createdSince(todayStart)} AND datetime(created_at) >= ?) AS sales,
       (SELECT COALESCE(SUM(total - COALESCE(book_change, 0) - COALESCE(mobile_amount, 0)), 0) FROM sales WHERE paid_by = 'cash' AND ${createdSince(todayStart)} AND datetime(created_at) >= ?)
       + (SELECT COALESCE(SUM(-amount), 0) FROM credit_entries WHERE sale_id IS NULL AND paid_by = 'cash' AND ${createdSince(todayStart)} AND datetime(created_at) >= ?)
       -- money for costs taken from the drawer (restaurant)
       - (SELECT COALESCE(SUM(amount), 0) FROM expenses WHERE paid_by = 'cash' AND datetime(COALESCE(paid_at, created_at)) >= ?) AS cash`,
    [todayStart, todayStart, todayStart, todayStart],
  );
  const { data: lowRows } = useQuery<{ low: number }>(
    `SELECT COUNT(*) AS low FROM products p ${STOCK_JOIN}
     WHERE p.archived_at IS NULL AND ${ON_HAND} <= COALESCE(p.low_stock_at, 0)`,
  );
  const today = todayRows[0] ?? { sales: 0, cash: 0 };
  // A meat shop has stock of its chicken, fish and milk only: just those run
  // low. If it sells none of them, the third box counts what is finished.
  const meatShop = sellsWithoutStock();
  const { data: meats } = useQuery<Pick<Product, 'name' | 'category' | 'sold_out_on'> & { low: number }>(
    `SELECT p.name, p.category, p.sold_out_on, ${ON_HAND} <= COALESCE(p.low_stock_at, 0) AS low
     FROM products p ${STOCK_JOIN} WHERE p.archived_at IS NULL AND ? = 1`,
    [meatShop ? 1 : 0],
  );
  const lowCount = meatShop ? meats.filter((p) => p.low && isCounted(p)).length : (lowRows[0]?.low ?? 0);
  const countFinished = meatShop && !meats.some(isCounted);
  // A restaurant has no stock: the third box shows what clients owe from today.
  const { data: creditRows } = useQuery<{ credit: number }>(
    `SELECT COALESCE(SUM(amount), 0) AS credit FROM credit_entries
     WHERE sale_id IS NOT NULL AND amount > 0 AND COALESCE(paid_by, '') != ? AND ${createdSince(todayStart)} AND datetime(created_at) >= ?`,
    [USED_CREDIT, todayStart],
  );
  // The chips on top: only the categories this shop really uses (a restaurant's
  // are the groups on its Menu), so a shop never sees 14 empty tabs.
  const { data: groupRows } = useQuery<{ category: string }>(
    "SELECT DISTINCT category FROM products WHERE category IS NOT NULL AND category != '' AND archived_at IS NULL ORDER BY category",
  );
  const categories = ['All', ...groupRows.map((g) => g.category)];
  const soldOutDay = todayKey();
  const [sells, setSells] = useState<Sells | null>(savedSells); // "What do you sell?", asked while there are no products
  const shopSells = sells ?? (isMeatShop() ? 'meat' : null); // or as answered on another phone
  const barcodes = !restaurant && !isMeatShop();
  // A shop with no products at all: ask the owner what it sells. Online, only
  // once everything has come down, so a second phone doesn't take a full shop
  // for an empty one.
  const { hasSynced } = useStatus();
  const emptyShop =
    isOwner && !restaurant && !isLoading && search.trim() === '' && category === 'All' && products.length === 0 && (!isOnlineShop() || !!hasSynced);

  // Shows a short message at the bottom for a few seconds.
  // (A new message restarts the clock, so the old one can't hide it early.)
  const messageTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  function showMessage(text: string) {
    setMessage(text);
    clearTimeout(messageTimer.current);
    messageTimer.current = setTimeout(() => setMessage(''), 3500);
  }

  // Called when the camera reads a barcode: find that product and put it in the cart.
  async function gotBarcode(text: string) {
    const code = text.trim();
    const codes = sameBarcodes(code);
    setScanning(false);
    const product = await db.getOptional<SellProduct>(
      `SELECT p.*, ${onHandSql('(SELECT SUM(qty_change) FROM stock_moves m WHERE m.product_id = p.id)')} AS on_hand
       FROM products p WHERE p.barcode IN (?, ?, ?, ?) AND p.archived_at IS NULL
       ORDER BY p.barcode = ? DESC LIMIT 1`,
      [...codes, code],
    );
    if (product && isMeasured(product)) {
      setWeighing({ product, editing: false });
    } else if (product) {
      cart.add(product);
      showMessage(t('Added {name}', { name: foodName(product.name) }));
    } else if (isOwner) {
      // A new code: add the product now, or put the code on one already there.
      setSearch('');
      setNewCode(code);
      setAdding(true);
    } else {
      showMessage(t('No product has barcode {code}. Ask the owner to add it.', { code }));
    }
  }

  // A barcode scanner on a computer types the code and presses Enter.
  // Anywhere on the screen: put that product in the cart.
  // Not while the checkout, a form or another panel is open: the scan would
  // change the cart behind it (or belong in the form's barcode box).
  useScannerKeys(
    (code) => void gotBarcode(code),
    !restaurant && panel !== 'checkout' && !adding && !weighing && !scanning && !receiptFor,
  );

  // A scan while the cursor is in a "how many" box of the cart: the box gives
  // the code back (see scanGuard), and it is the next product.
  const scanInCart = useRef<(code: string) => void>(() => {});
  scanInCart.current = (code) => {
    if (!restaurant && panel === 'cart' && !weighing && document.activeElement?.matches('.qty-box')) void gotBarcode(code);
  };
  useEffect(() => onScan((code) => scanInCart.current(code)), []);

  // Enter in the search box (a scanner typing there, or a typed barcode):
  // a product with exactly that barcode goes in the cart and the box empties.
  async function searchEnter(value: string) {
    const code = value.trim();
    if (!code || restaurant) return;
    const hit = await db.getOptional<{ id: string }>('SELECT id FROM products WHERE barcode IN (?, ?, ?, ?) AND archived_at IS NULL LIMIT 1', sameBarcodes(code));
    if (hit) {
      setSearch('');
      await gotBarcode(code);
    } else if (/^\d{6,}$/.test(code)) {
      await gotBarcode(code); // opens the form to add it (owner)
    }
  }

  // Tapping a tile: a piece product goes straight in, a kg product asks how much.
  // One tap is enough: tapping a product that is already in the cart does not
  // add more. How many is changed in the cart, with − and +.
  function tapProduct(p: Product) {
    if (meatShop && isFinished(p)) return setBringBack(p);
    if (cart.qtyOf(p.id) > 0) {
      showMessage(t('{name} is already in the cart. Use + there for more.', { name: foodName(p.name) }));
      return;
    }
    if (isMeasured(p)) setWeighing({ product: p, editing: false });
    else cart.add(p);
  }

  // The same function for every tile, so they are not all drawn again each time.
  const tapNow = useRef(tapProduct);
  tapNow.current = tapProduct;
  const [onTapTile] = useState(() => (p: SellProduct) => tapNow.current(p));

  // Stock of a product right now (from the grid's query), for the How much panel.
  // (A product hidden by the search box still has the stock it was added with.)
  // Goat, beef and camel have none (0: the cart then says nothing about it).
  const onHandOf = (p: Product) =>
    !hasStock(p) ? 0 : products.find((x) => x.id === p.id)?.on_hand ?? (p as Partial<SellProduct>).on_hand ?? 0;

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
        saleId: await newSaleId(),
      });
    } catch (error) {
      console.error('The sale could not be saved:', error);
      reportError(error, 'error', 'Save sale');
      showMessage(t('The sale was not saved. Try again.'));
      return;
    }
    showMessage(saleMessage(saved, choice, cart.total));
    cart.clear();
    setPanel('none');
    if (choice.receipt !== 'none') setReceiptFor({ saleId: saved.saleId, how: choice.receipt });
  }

  // "Sale saved · Give change 1,500": what to tell the waiter after paying.
  function saleMessage({ change, bookChange }: { change: number; bookChange: number }, choice: CheckoutChoice, total: number) {
    // What is new in the book after this sale (money the client already had
    // with us and used up now is not news).
    const newInBook = bookChange - choice.clientCredit;
    return (
      newInBook > 0
        ? t('Sale saved · You demand {money}', { money: formatMoney(newInBook) })
        : newInBook < 0
          ? t('Sale saved · Client demands {money}', { money: formatMoney(-newInBook) })
          : change
            ? t('Sale saved · Give change {money}', {
                // Paid in other money: the change is given in that money too.
                money: choice.paidChange != null && choice.paidCurrency ? formatMoney(choice.paidChange, choice.paidCurrency) : formatMoney(change),
              })
            : t('Sale of {money} saved', { money: formatMoney(total) })
    );
  }

  // Pay on an order waiting to pay: its dishes at the prices they were ordered at.
  async function startPaying(id: string) {
    const lines = await orderCartLines(id);
    if (!lines.length) return;
    setPayingOrder({ id, lines, total: lines.reduce((sum, l) => sum + lineTotal(l.qty, l.product.price ?? 0), 0) });
  }

  async function payOrder(choice: CheckoutChoice) {
    if (!payingOrder) return;
    try {
      const saved = await saveSale({
        lines: payingOrder.lines,
        total: payingOrder.total,
        ...choice,
        noStock: true,
        ...orderPayment(payingOrder.id, payingOrder.lines),
      });
      showMessage(saleMessage(saved, choice, payingOrder.total));
      setPayingOrder(null);
      setOrderView('list');
      if (choice.receipt !== 'none') setReceiptFor({ saleId: saved.saleId, how: choice.receipt });
    } catch (error) {
      if (error instanceof OrderClosedError) {
        showMessage(t('This order is already paid or cancelled.'));
        setPayingOrder(null);
        setOrderView('list');
        return;
      }
      if (error instanceof OrderChangedError) {
        showMessage(t('This order was changed on another phone. Check it and pay again.'));
        setOrderView({ id: payingOrder.id });
        setPayingOrder(null);
        return;
      }
      console.error('The bill could not be saved:', error);
      reportError(error, 'error', 'Pay order');
      showMessage(t('The sale was not saved. Try again.'));
    }
  }

  // "Add more dishes" on an order: the menu opens, and the cart goes into
  // that order instead of being paid.
  function startAdding(order: { id: string; name: string }) {
    if (cart.lines.length) {
      showMessage(t('Pay or empty the cart first.'));
      return;
    }
    setAddingTo(order);
    setOrderView(null);
  }

  const finishAdding = () => void addingBusy.run(addDishes);
  async function addDishes() {
    if (!addingTo) return;
    try {
      await addToOrder(addingTo.id, cart.lines);
    } catch (error) {
      showMessage(error instanceof OrderClosedError ? t('This order is already paid or cancelled.') : t('The change was not saved. Try again.'));
      if (error instanceof OrderClosedError) setAddingTo(null);
      return;
    }
    cart.clear();
    setOrderView({ id: addingTo.id });
    setAddingTo(null);
  }

  const payingSheet = payingOrder && (
    <CheckoutSheet
      total={payingOrder.total}
      backLabel={t('Back to order')}
      onConfirm={payOrder}
      onBack={() => setPayingOrder(null)}
    />
  );
  // The receipt of the sale just saved, when Print or WhatsApp was picked.
  const receiptSheet = receiptFor && (
    <ReceiptSheet saleId={receiptFor.saleId} start={receiptFor.how} onMessage={showMessage} onClose={() => setReceiptFor(null)} />
  );
  // (Drawn with the message, which every view of this screen shows.)
  const toast = (
    <>
      {message && <div className="toast">{message}</div>}
      {receiptSheet}
    </>
  );

  if (restaurant && orderView === 'list') {
    return (
      <>
        <WaitingList onBack={() => setOrderView(null)} onOpen={(id) => setOrderView({ id })} onPay={startPaying} />
        {payingSheet}
        {toast}
      </>
    );
  }
  if (restaurant && orderView && orderView !== 'list') {
    return (
      <>
        <OrderScreen
          key={orderView.id}
          orderId={orderView.id}
          onBack={() => setOrderView('list')}
          onAddMore={startAdding}
          onPay={startPaying}
          onMessage={showMessage}
        />
        {payingSheet}
        {toast}
      </>
    );
  }

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>{shops[0]?.name ?? t('My Shop')}</h1>
        <p>{t('Selling as {name}', { name: staff?.name ? staffName(staff.name) : isOwner ? t('Owner') : t('Worker') })}</p>
        <div className="today">
          <div>
            <small>{t('Sales today')}</small>
            <FitMoney amount={today.sales} />
          </div>
          <div>
            <small>{t('Cash in hand')}</small>
            <FitMoney amount={today.cash} />
          </div>
          {restaurant ? (
            <div className="warn">
              <small>{t('Credit today')}</small>
              <FitMoney amount={creditRows[0]?.credit ?? 0} />
            </div>
          ) : countFinished ? (
            <div className="warn">
              <small>{t('Finished')}</small>
              <strong>{meats.filter(isFinished).length}</strong>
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
            placeholder={restaurant ? t('Find a dish') : barcodes ? t('Name or barcode') : t('Name')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void searchEnter(e.currentTarget.value);
            }}
          />
          {barcodes && (
            <button className="scan-button" onClick={() => setScanning(true)} aria-label={t('Scan barcode')}>
              📷
            </button>
          )}
        </div>
      </header>
      <WrongClock />
      <RenewReminder access={currentAccess()} />
      {isOwner && <PriceCheck />}
      {restaurant && !addingTo && (
        <WaitingStrip onOpenList={() => setOrderView('list')} onOpenOrder={(id) => setOrderView({ id })} />
      )}
      {addingTo && (
        <div className="adding-banner">
          <span>{t('Adding to {name}: tap the dishes', { name: addingTo.name })}</span>
          <button
            className="link-button"
            onClick={() => {
              cart.clear();
              setOrderView({ id: addingTo.id });
              setAddingTo(null);
            }}
          >
            {t('Cancel')}
          </button>
        </div>
      )}

      {emptyShop && <StartList sells={shopSells} onPick={setSells} onMessage={showMessage} />}

      {!emptyShop && <div className="chips page-chips">
        {categories.map((c) => (
          <button key={c} className={c === category ? 'chip active' : 'chip'} onClick={() => setCategory(c)}>
            {c === 'All' ? tWord(c) : categoryLabel(c)}
          </button>
        ))}
      </div>}

      {isLoading && <p className="empty">{t('Loading…')}</p>}
      {!isLoading && !emptyShop && products.length === 0 && (
        <p className="empty">{restaurant && search ? t('No dishes found.') : restaurant ? t('No dishes yet. Add them on the Menu tab.') : t('No products found.')}</p>
      )}
      {!isLoading && restaurant && isOwner && products.length === 0 && !search && category === 'All' && (
        <div className="report">
          <button className="primary-button" onClick={onOpenMenu}>
            {t('Open the Menu')}
          </button>
        </div>
      )}

      <div className="product-grid">
        {/* `after`: owner only, a tile at the end of the grid to add a new product.
            (A restaurant adds dishes on the Menu tab.)
            (Not while loading: a tap meant for the first product would open the form.) */}
        <GrowingList
          items={products}
          after={
            isOwner && !restaurant && !isLoading && !(emptyShop && shopSells === 'meat') && (
              <button className="product-card add-tile" onClick={() => setAdding(true)}>
                <span className="product-emoji">＋</span>
                <span className="product-name">{t('New product')}</span>
              </button>
            )
          }
        >
          {(p) => (
            <ProductCard
              key={p.id}
              product={p}
              inCart={cart.qtyOf(p.id)}
              onTap={onTapTile}
              look={`${getLang()} ${currencyCode()}`}
              restaurant={restaurant}
              soldOut={meatShop ? isFinished(p) : restaurant && p.sold_out_on === soldOutDay}
              noStock={!hasStock(p)}
            />
          )}
        </GrowingList>
      </div>

      {/* The blue bar only shows when something is in the cart.
          A restaurant gets two buttons: pay now, or save and pay later. */}
      {cart.itemCount > 0 && restaurant ? (
        <div className="cart-bar two">
          <button className="cart-bar-sum" onClick={() => setPanel('cart')}>
            <Money amount={cart.total} size={16} />
            <small>{tn(cart.itemCount, '{n} item', '{n} items')}</small>
          </button>
          {addingTo ? (
            <button className="cart-bar-main" onClick={finishAdding}>
              <span>{t('Add to {name}', { name: addingTo.name })}</span>
            </button>
          ) : (
            <>
              <button className="cart-bar-alt" onClick={() => setPanel('cart')}>{t('Pay now')}</button>
              <button className="cart-bar-main" onClick={() => setSavingOrder(true)}>{t('Save, pay later')}</button>
            </>
          )}
        </div>
      ) : cart.itemCount > 0 && (
        <button className="cart-bar" onClick={() => setPanel('cart')}>
          <span>
            {tn(cart.itemCount, '{n} item', '{n} items')} · <Money amount={cart.total} size={16} />
          </span>
          <em>{t('Pay')}</em>
        </button>
      )}

      {savingOrder && (
        <SaveOrderSheet
          lines={cart.lines}
          total={cart.total}
          onClose={() => setSavingOrder(false)}
          onSaved={(name) => {
            cart.clear();
            setSavingOrder(false);
            // Up to "Waiting to pay", where the order now is: from far down the
            // menu it looked like it was gone.
            window.scrollTo(0, 0);
            showMessage(t('{name} saved · pay when the food has come', { name }));
          }}
        />
      )}

      {panel === 'cart' && (
        <CartSheet
          lines={cart.lines}
          onHandOf={restaurant ? undefined : onHandOf}
          total={cart.total}
          onAdd={(line) => cart.add(line.product)}
          onRemoveOne={(line) => cart.removeOne(line.product.id)}
          onSetQty={(line, qty) => cart.setQty(line.product, qty)}
          onRemoveLine={(line) => cart.setQty(line.product, 0)}
          onTapWeight={(line) => setWeighing({ product: line.product, editing: true })}
          onFinish={() => (addingTo ? finishAdding() : setPanel('checkout'))}
          finishLabel={addingTo ? t('Add to {name}', { name: addingTo.name }) : undefined}
          onClose={() => setPanel('none')}
        />
      )}

      {panel === 'checkout' && (
        <CheckoutSheet total={cart.total} onConfirm={finishSale} onBack={() => setPanel('cart')} />
      )}

      {adding && (
        <NewProduct
          onClose={() => {
            setAdding(false);
            setNewCode('');
          }}
          // A code that was just scanned, or one typed in the search box.
          initialBarcode={newCode || (/^\d{6,}$/.test(search) ? search : '')}
          scanned={newCode !== ''}
          onSaved={() => newCode && showMessage(t('Saved. Scan it again to put it in the cart.'))}
          onLinked={(name) => showMessage(t('Barcode saved on {name}. Scan it again to put it in the cart.', { name }))}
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
          onFinished={
            !hasStock(weighing.product)
              ? (qty) => {
                  const { product, editing } = weighing;
                  if (qty > 0 && editing) cart.setQty(product, qty);
                  else if (qty > 0) cart.add(product, qty);
                  setWeighing(null);
                  void setFinished([product.id], true).then(() => showMessage(t('{name} is finished', { name: foodName(product.name) })));
                }
              : undefined
          }
        />
      )}

      {bringBack && (
        <BackSheet
          product={bringBack}
          onClose={() => setBringBack(null)}
          onBack={() => {
            const product = bringBack;
            setBringBack(null);
            // On to selling it, as if it was never finished.
            void setFinished([product.id], false).then(() => tapNow.current({ ...product, sold_out_on: null } as SellProduct));
          }}
        />
      )}

      {scanning && <BarcodeScanner onFound={gotBarcode} onClose={() => setScanning(false)} />}

      {toast}
    </div>
  );
}
