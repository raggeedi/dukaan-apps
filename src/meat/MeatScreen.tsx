import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { ProductWithStock } from '../screens/StockScreen';
import type { Product } from '../db/schema';
import { Money } from '../components/MoneySign';
import { NewProduct } from '../components/NewProduct';
import { ProductForm } from '../components/ProductForm';
import { ProductPic } from '../components/ProductPic';
import { RestockSheet } from '../components/RestockSheet';
import { categoryEmoji, categoryLabel } from '../lib/categories';
import { foodName, foodNameSql } from '../lib/foodNames';
import { MEAT_CATEGORIES } from '../lib/meat';
import { formatMoney } from '../lib/money';
import { searchPhotos } from '../lib/shopPhotos';
import { ON_HAND, STOCK_JOIN, isMeasured, lineTotal, measureText, stockText, unitWord } from '../lib/units';
import { useSession } from '../session/SessionContext';
import { t, tn } from '../i18n/i18n';
import { isCounted, isFinished, setFinished } from './noStock';
import { ReadyRows, useReadyKinds } from './ReadyRows';

// A meat shop's Meat tab, in place of Stock. Goat, beef and camel have a price
// and a switch. Off = finished: it can't be sold until someone switches it on
// again. The switch of a group does all of it: a goat that is sold out, or a
// new one that came. Workers can switch too; only the owner changes prices.
//
// Chicken, fish and milk have stock (see noStock.ts), as on the Stock tab of
// other shops: "Buy soon" on top, and a tap for a delivery or a count.
export function MeatScreen() {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ProductWithStock | null>(null); // chicken, fish or milk: its stock
  const [editing, setEditing] = useState<ProductWithStock | null>(null);
  const [adding, setAdding] = useState(false);
  const [ready, setReady] = useState(''); // the meat or milk whose price is being written
  const { isOwner } = useSession();
  const typed = search.trim();
  const { data: products, isLoading } = useQuery<ProductWithStock & { hit: number }>(
    `SELECT p.*, ${ON_HAND} AS on_hand, (p.name LIKE ? OR ${foodNameSql('p.name')} LIKE ?) AS hit
     FROM products p ${STOCK_JOIN} WHERE p.archived_at IS NULL ORDER BY p.name`,
    [`%${typed}%`, `%${typed}%`],
  );
  const finished = products.filter(isFinished).length;
  const found = products.filter((p) => p.hit);
  const counted = products.filter(isCounted);
  const isLow = (p: ProductWithStock) => isCounted(p) && p.on_hand <= (p.low_stock_at ?? 0);
  const low = found.filter(isLow);
  // What the chicken, fish and milk are worth at selling price.
  const value = counted.reduce((sum, p) => sum + lineTotal(Math.max(0, p.on_hand), p.price ?? 0), 0);
  const used = [...new Set(products.map((p) => p.category ?? ''))];
  const groups = [...MEAT_CATEGORIES.filter((c) => used.includes(c)), ...used.filter((c) => !MEAT_CATEGORIES.includes(c)).sort()];

  // The meat and milk the shop doesn't sell yet, waiting for a price.
  const { kinds, loading } = useReadyKinds();
  const hits = typed ? new Set(searchPhotos(typed).map((p) => p.id)) : null;
  const waiting = isOwner && !loading ? kinds.filter((k) => !hits || hits.has(k.id)) : [];

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>{t('Meat')}</h1>
        {counted.length > 0 ? (
          <>
            <p>{t('Stock value {money} at selling price', { money: formatMoney(value) })}</p>
            <div className="today two">
              <div>
                <small>{t('Finished')}</small>
                <strong>{finished}</strong>
              </div>
              <div className="warn">
                <small>{t('Buy soon')}</small>
                <strong>{tn(products.filter(isLow).length, '{n} item', '{n} items')}</strong>
              </div>
            </div>
          </>
        ) : (
          <p>{finished > 0 ? tn(finished, '{n} finished', '{n} finished') : t('Switch off what is finished')}</p>
        )}
        <input className="search" type="search" placeholder={t('Name')} value={search} onChange={(e) => setSearch(e.target.value)} />
      </header>

      {isLoading && <p className="empty">{t('Loading…')}</p>}
      {!isLoading && found.length === 0 && waiting.length === 0 && (
        <p className="empty">{products.length === 0 && isOwner ? t('No products yet. Tap + New product.') : t('No products found.')}</p>
      )}

      {/* Chicken, fish and milk at or below their warning level. */}
      {low.length > 0 && (
        <section className="buy-soon">
          <h2>{t('Buy soon')}</h2>
          {low.map((p) => (
            <div className="buy-row" key={p.id}>
              <ProductPic product={p} />
              <span className="buy-row-text">
                {foodName(p.name)}
                <small>{p.on_hand <= 0 ? t('None left') : t('Only {qty} left', { qty: stockText(p.on_hand, p.unit) })}</small>
              </span>
              <button onClick={() => setSelected(p)}>{t('Restock')}</button>
            </div>
          ))}
        </section>
      )}

      {groups.map((group) => {
        const mine = found.filter((p) => (p.category ?? '') === group && !isLow(p));
        const rows = mine.filter((p) => !isCounted(p));
        const all = products.filter((p) => (p.category ?? '') === group && !isCounted(p)); // for the switch
        if (mine.length === 0) return null;
        // On while anything of it can still be sold.
        const on = all.some((p) => !isFinished(p));
        const label = categoryLabel(group);
        return (
          <section className="meat-group" key={group}>
            <h2>
              <span>
                {categoryEmoji(group)} {label}
              </span>
              {all.length > 1 && (
                <>
                  <small>{t('all')}</small>
                  <Switch on={on} label={t('All: {name}', { name: label })} onChange={(next) => setFinished(all.map((p) => p.id), !next)} />
                </>
              )}
            </h2>
            {mine.filter(isCounted).map((p) => (
              <button key={p.id} className="menu-row counted" onClick={() => setSelected(p)}>
                <ProductPic product={p} className="product-emoji small" />
                <span className="stock-row-text">
                  <strong>{foodName(p.name)}</strong>
                  <span>
                    <Money amount={p.price ?? 0} size={14} />
                    {isMeasured(p) && ` / ${unitWord(1, p.unit)}`}
                  </span>
                </span>
                <span className="stock-count">
                  {isMeasured(p) ? measureText(p.on_hand, p.unit).split(' ')[0] : p.on_hand}
                  <small>{isMeasured(p) ? unitWord(p.on_hand, p.unit) : t('in stock')}</small>
                </span>
              </button>
            ))}
            {rows.map((p) => (
              <div key={p.id} className={`menu-row${isFinished(p) ? ' off' : ''}`}>
                <button className="menu-row-main" onClick={() => setEditing(p)} disabled={!isOwner}>
                  <ProductPic product={p} className="product-emoji small" />
                  <span className="stock-row-text">
                    <strong>{foodName(p.name)}</strong>
                    {isFinished(p) ? (
                      <small className="c-neg">{t('Finished')}</small>
                    ) : (
                      <span>
                        <Money amount={p.price ?? 0} size={14} />
                        {isMeasured(p) && ` / ${unitWord(1, p.unit)}`}
                      </span>
                    )}
                  </span>
                </button>
                <Switch on={!isFinished(p)} label={foodName(p.name)} onChange={(next) => setFinished([p.id], !next)} />
              </div>
            ))}
          </section>
        );
      })}

      {waiting.length > 0 && (
        <div className="ready-list">
          <h2>{t('Ready to add')}</h2>
          <p className="sheet-note">{t('Tap what you sell, then write its price.')}</p>
          <ReadyRows kinds={waiting} onPick={setReady} />
        </div>
      )}

      {isOwner && (
        <button className="cart-bar add-product-bar" onClick={() => setAdding(true)}>
          <strong>+ {t('New product')}</strong>
        </button>
      )}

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

function Switch({ on, label, onChange }: { on: boolean; label: string; onChange: (on: boolean) => Promise<void> }) {
  return <button className={`switch${on ? ' on' : ''}`} role="switch" aria-checked={on} aria-label={label} onClick={() => void onChange(!on)} />;
}

// Sell: a tap on a finished meat asks if it is back.
export function BackSheet({ product, onBack, onClose }: { product: Product; onBack: () => void; onClose: () => void }) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2 className="with-pic">
            <ProductPic product={product} className="product-emoji tiny" /> {foodName(product.name)}
          </h2>
          <button className="link-button" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>
        <p className="sheet-note">{t('It is marked finished, so it can’t be sold now.')}</p>
        <button className="primary-button" onClick={onBack}>
          {t('It is back, sell it')}
        </button>
      </div>
    </div>
  );
}
