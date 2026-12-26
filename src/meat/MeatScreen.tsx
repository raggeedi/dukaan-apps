import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Product } from '../db/schema';
import { Money } from '../components/MoneySign';
import { NewProduct } from '../components/NewProduct';
import { ProductForm } from '../components/ProductForm';
import { ProductPic } from '../components/ProductPic';
import { categoryEmoji, categoryLabel } from '../lib/categories';
import { foodName, foodNameSql } from '../lib/foodNames';
import { MEAT_CATEGORIES } from '../lib/meat';
import { searchPhotos } from '../lib/shopPhotos';
import { isMeasured, unitWord } from '../lib/units';
import { useSession } from '../session/SessionContext';
import { t, tn } from '../i18n/i18n';
import { isFinished, setFinished } from './noStock';
import { ReadyRows, useReadyKinds } from './ReadyRows';

// A meat shop's Meat tab, in place of Stock: every product with its price and
// a switch. Off = finished: it can't be sold until someone switches it on
// again. The switch of a group does all of it: a goat that is sold out, or a
// new one that came. Workers can switch too; only the owner changes prices.
export function MeatScreen() {
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Product | null>(null);
  const [adding, setAdding] = useState(false);
  const [ready, setReady] = useState(''); // the meat or milk whose price is being written
  const { isOwner } = useSession();
  const typed = search.trim();
  const { data: products, isLoading } = useQuery<Product & { hit: number }>(
    `SELECT *, (name LIKE ? OR ${foodNameSql('name')} LIKE ?) AS hit FROM products WHERE archived_at IS NULL ORDER BY name`,
    [`%${typed}%`, `%${typed}%`],
  );
  const finished = products.filter(isFinished).length;
  const found = products.filter((p) => p.hit);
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
        <p>{finished > 0 ? tn(finished, '{n} finished', '{n} finished') : t('Switch off what is finished')}</p>
        <input className="search" type="search" placeholder={t('Name')} value={search} onChange={(e) => setSearch(e.target.value)} />
      </header>

      {isLoading && <p className="empty">{t('Loading…')}</p>}
      {!isLoading && found.length === 0 && waiting.length === 0 && (
        <p className="empty">{products.length === 0 && isOwner ? t('No products yet. Tap + New product.') : t('No products found.')}</p>
      )}

      {groups.map((group) => {
        const all = products.filter((p) => (p.category ?? '') === group);
        const rows = all.filter((p) => p.hit);
        if (rows.length === 0) return null;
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
