import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Product } from '../db/schema';
import { formatMoney } from '../lib/money';
import { Money } from '../components/MoneySign';
import { GrowingList } from '../components/GrowingList';
import { ProductPic } from '../components/ProductPic';
import { RestockSheet } from '../components/RestockSheet';
import { NewProduct } from '../components/NewProduct';
import { ProductForm } from '../components/ProductForm';
import { ReadyRows, useReadyKinds } from '../meat/ReadyRows';
import { searchPhotos } from '../lib/shopPhotos';
import { ON_HAND, STOCK_JOIN, isMeasured, lineTotal, measureText, stockText, unitWord } from '../lib/units';
import { t, tn } from '../i18n/i18n';
import { foodName, foodNameSql } from '../lib/foodNames';
import { isMeatShop } from '../lib/meat';
import { sameBarcodes } from '../lib/barcodeNames';

// A product plus how many the shop has right now.
export type ProductWithStock = Product & { on_hand: number };

export function StockScreen() {
  const [search, setSearch] = useState('');
  const [onlyLow, setOnlyLow] = useState(false);
  const [selected, setSelected] = useState<ProductWithStock | null>(null);
  const [adding, setAdding] = useState(false);
  const [ready, setReady] = useState(''); // the meat or milk whose price is being written
  const [editing, setEditing] = useState<ProductWithStock | null>(null);

  // Stock on hand = the sum of every stock move for that product.
  // Products that have no moves yet get 0.
  // Because useQuery watches both tables, the numbers change by themselves
  // after a sale on the Sell screen or a restock here.
  // `hit`: found by the search box. The totals on top count every product.
  const { data: products, isLoading } = useQuery<ProductWithStock & { hit: number }>(
    `SELECT p.*, ${ON_HAND} AS on_hand,
            (p.name LIKE ? OR ${foodNameSql('p.name')} LIKE ? OR (? != '' AND COALESCE(p.barcode, '') IN (?, ?, ?, ?))) AS hit
     FROM products p
     ${STOCK_JOIN}
     WHERE p.archived_at IS NULL
     ORDER BY on_hand <= COALESCE(p.low_stock_at, 0) DESC, p.name`,
    [`%${search.trim()}%`, `%${search.trim()}%`, search.trim(), ...sameBarcodes(search)],
  );

  const isLow = (p: ProductWithStock) => p.on_hand <= (p.low_stock_at ?? 0);
  const lowCount = products.filter(isLow).length;
  const found = products.filter((p) => p.hit);
  const low = found.filter(isLow);
  // "Buy soon" goes in its own box on top; the list below has the rest.
  const rest = onlyLow ? [] : found.filter((p) => !isLow(p));
  // What everything on the shelf is worth at selling price.
  const value = products.reduce((sum, p) => sum + lineTotal(Math.max(0, p.on_hand), p.price ?? 0), 0);

  // A meat shop: the meat and milk it doesn't sell yet, waiting for a price.
  const { kinds, loading } = useReadyKinds();
  const typed = search.trim();
  const hits = typed ? new Set(searchPhotos(typed).map((p) => p.id)) : null;
  const waiting = isMeatShop() && !onlyLow && !loading ? kinds.filter((k) => !hits || hits.has(k.id)) : [];

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>{t('Stock')}</h1>
        <p>{t('Stock value {money} at selling price', { money: formatMoney(value) })}</p>
        <div className="today two">
          <div>
            <small>{t('Products')}</small>
            <strong>{products.length}</strong>
          </div>
          <div className="warn">
            <small>{t('Buy soon')}</small>
            <strong>{tn(lowCount, '{n} item', '{n} items')}</strong>
          </div>
        </div>
        <input
          className="search"
          type="search"
          placeholder={isMeatShop() ? t('Name') : t('Name or barcode')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </header>

      <div className="chips page-chips">
        <button className={!onlyLow ? 'chip active' : 'chip'} onClick={() => setOnlyLow(false)}>
          {t('All')}
        </button>
        <button className={onlyLow ? 'chip active' : 'chip'} onClick={() => setOnlyLow(true)}>
          {t('Buy soon')} ({lowCount})
        </button>
      </div>

      {isLoading && <p className="empty">{t('Loading…')}</p>}
      {!isLoading && found.length === 0 && waiting.length === 0 && <p className="empty">{products.length === 0 ? t('No products yet. Tap + New product.') : t('No products found.')}</p>}

      {/* Products at or below their warning level, with a quick Restock button. */}
      {low.length > 0 && (
        <section className="buy-soon">
          <h2>{t('Buy soon')}</h2>
          <GrowingList items={low}>
            {(p) => (
              <div className="buy-row" key={p.id}>
                <ProductPic product={p} />
                <span className="buy-row-text">
                  {foodName(p.name)}
                  <small>{p.on_hand <= 0 ? t('None left') : t('Only {qty} left', { qty: stockText(p.on_hand, p.unit) })}</small>
                </span>
                <button onClick={() => setSelected(p)}>{t('Restock')}</button>
              </div>
            )}
          </GrowingList>
        </section>
      )}

      {rest.length > 0 && <h2 className="section-title">{t('Everything else')}</h2>}
      <div className="stock-list">
        <GrowingList items={rest}>
          {(p) => (
            <button key={p.id} className="stock-row" onClick={() => setSelected(p)}>
              <ProductPic product={p} className="product-emoji small" />
              <span className="stock-row-text">
                <strong>{foodName(p.name)}</strong>
                <span>
                  <Money amount={p.price ?? 0} size={14} />
                  {isMeasured(p) && ` / ${unitWord(1, p.unit)}`}
                </span>
              </span>
              <span className="stock-count">
                {/* "24.5" over "kg", "80" over "yards", "12" over "in stock". */}
                {isMeasured(p) ? measureText(p.on_hand, p.unit).split(' ')[0] : p.on_hand}
                <small>{isMeasured(p) ? unitWord(p.on_hand, p.unit) : t('in stock')}</small>
              </span>
            </button>
          )}
        </GrowingList>
      </div>

      {waiting.length > 0 && (
        <div className="ready-list">
          <h2>{t('Ready to add')}</h2>
          <p className="sheet-note">{t('Tap what you sell, then write its price and stock.')}</p>
          <ReadyRows kinds={waiting} onPick={setReady} />
        </div>
      )}

      <button className="cart-bar add-product-bar" onClick={() => setAdding(true)}>
        <strong>+ {t('New product')}</strong>
      </button>

      {selected && (
        <RestockSheet
          // The row as it is now (a sale on another phone changes its stock).
          product={products.find((p) => p.id === selected.id) ?? selected}
          onClose={() => setSelected(null)}
          onEdit={() => {
            setEditing(products.find((p) => p.id === selected.id) ?? selected);
            setSelected(null);
          }}
        />
      )}
      {editing && <ProductForm product={editing} onClose={() => setEditing(null)} />}
      {adding && <NewProduct onClose={() => setAdding(false)} />}
      {ready && <ProductForm ready={ready} onClose={() => setReady('')} />}
    </div>
  );
}
