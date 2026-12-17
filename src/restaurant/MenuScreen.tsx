import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Product } from '../db/schema';
import { useSession } from '../session/SessionContext';
import { t, tWord } from '../i18n/i18n';
import { saveDish, setSoldOut, todayKey } from './restaurantActions';
import { isKg } from '../lib/units';

// Dish groups offered on the form. Groups already used show too.
export const RESTAURANT_CATEGORIES = ['Rice & meat', 'Breakfast', 'Snacks', 'Drinks', 'Other'];

// The Menu tab: every dish with its price, and (for the owner) its rough cost
// and the profit on each plate. One switch hides a dish that ran out today;
// it comes back by itself tomorrow.
export function MenuScreen() {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const { isOwner } = useSession();
  const today = todayKey();

  const { data: dishes } = useQuery<Product>(
    `SELECT * FROM products WHERE name LIKE ? AND (? = 'All' OR category = ?) ORDER BY category, name`,
    [`%${search}%`, category, category],
  );
  const { data: categoryRows } = useQuery<{ category: string }>(
    "SELECT DISTINCT category FROM products WHERE category IS NOT NULL AND category != '' ORDER BY category",
  );
  const soldOut = dishes.filter((d) => d.sold_out_on === today).length;

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>{t('Menu')}</h1>
        <p>{soldOut > 0 ? t('{n} sold out today', { n: soldOut }) : t("Switch off what's finished today")}</p>
        <input
          className="search"
          type="search"
          placeholder={t('Find a dish')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </header>

      <div className="chips page-chips">
        {['All', ...categoryRows.map((c) => c.category)].map((c) => (
          <button key={c} className={c === category ? 'chip active' : 'chip'} onClick={() => setCategory(c)}>
            {tWord(c)}
          </button>
        ))}
      </div>

      {dishes.length === 0 && <p className="empty">{t('No dishes yet. Tap + New dish.')}</p>}
      <div className="stock-list">
        {dishes.map((d) => {
          const out = d.sold_out_on === today;
          const price = d.price ?? 0;
          return (
            <div key={d.id} className={`stock-row menu-row${out ? ' off' : ''}`}>
              <button className="menu-row-main" onClick={() => isOwner && setEditing(d)} disabled={!isOwner}>
                <span className="product-emoji small">{d.emoji}</span>
                <span className="order-row-text">
                  <strong>{d.name}</strong>
                  {out ? (
                    <small className="c-neg">{t('Sold out today')}</small>
                  ) : (
                    <small>
                      {t('Price')} {price.toLocaleString('en-US')}
                      {isKg(d) && ` / ${t('plate')}`}
                      {isOwner && d.cost_price != null && (
                        <>
                          {' · '}
                          {t('cost')} {d.cost_price.toLocaleString('en-US')}
                          <b className="c-pos dish-profit">
                            {t('profit')} {(price - d.cost_price).toLocaleString('en-US')}
                          </b>
                        </>
                      )}
                    </small>
                  )}
                </span>
              </button>
              <button
                className={`switch${out ? '' : ' on'}`}
                role="switch"
                aria-checked={!out}
                aria-label={out ? t('Sold out today') : t('Available')}
                onClick={() => setSoldOut(d.id, !out)}
              />
            </div>
          );
        })}
      </div>

      {isOwner && (
        <button className="cart-bar add-product-bar" onClick={() => setEditing('new')}>
          ＋ {t('New dish')}
        </button>
      )}

      {editing && <DishForm dish={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

// Add or change a dish: name, price, rough cost per plate, group and picture.
function DishForm({ dish, onClose }: { dish: Product | null; onClose: () => void }) {
  const [name, setName] = useState(dish?.name ?? '');
  const [price, setPrice] = useState(dish?.price ? String(dish.price) : '');
  const [cost, setCost] = useState(dish?.cost_price != null ? String(dish.cost_price) : '');
  const [category, setCategory] = useState(dish?.category ?? RESTAURANT_CATEGORIES[0]);
  const [emoji, setEmoji] = useState(dish?.emoji ?? '🍽️');
  // Sold by the plate (¼, ½, ¾, 1…) like rice and meat, or one by one like chapati and tea.
  const [plate, setPlate] = useState(dish ? isKg(dish) : true);
  const canSave = name.trim() !== '' && Number(price) > 0;
  const profit = Number(price) - Number(cost);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    await saveDish({
      id: dish?.id,
      name: name.trim(),
      price: Math.round(Number(price)),
      costPrice: cost === '' ? null : Math.round(Number(cost)),
      category,
      emoji: emoji.trim(),
      plate,
    });
    onClose();
  }

  const groups = [...new Set([...RESTAURANT_CATEGORIES, ...(dish?.category ? [dish.category] : [])])];
  const pictures = ['🍚', '🍛', '🍖', '🍝', '🥩', '🐟', '🍗', '🥔', '🫓', '🥞', '🥟', '🍳', '🥗', '☕', '🥤', '🥛', '🍌', '🍽️'];

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet form" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="sheet-header">
          <h2>{dish ? t('Change dish') : t('New dish')}</h2>
          <button type="button" className="link-button" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>
        <label>
          {t('Name')} *
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('e.g. Rice and goat meat')} autoFocus={!dish} />
        </label>
        <label>{t('How is it sold?')}</label>
        <div className="segmented">
          <button type="button" className={plate ? 'active' : ''} onClick={() => setPlate(true)}>
            {t('By plate')}
          </button>
          <button type="button" className={!plate ? 'active' : ''} onClick={() => setPlate(false)}>
            {t('One by one')}
          </button>
        </div>
        <small className="sheet-note">
          {plate ? t('Rice, pasta, meat: the client can take ¼, ½, ¾ or a full plate.') : t('Chapati, tea, sambuus: 1, 2, 3 and more.')}
        </small>
        <label>
          {plate ? t('Price of a full plate') : t('Price')} *
          <input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} />
        </label>
        <label>
          {plate ? t('Cost of a full plate (rough)') : t('Cost of one (rough)')}
          <input inputMode="numeric" value={cost} onChange={(e) => setCost(e.target.value.replace(/\D/g, ''))} />
          <small className="sheet-note">{t('Meat, rice, oil, gas for one plate. Used to work out profit.')}</small>
        </label>
        {cost !== '' && Number(price) > 0 && (
          <p className={profit >= 0 ? 'good-text' : 'error-text'}>
            {plate
              ? t('Profit per full plate: {money}', { money: profit.toLocaleString('en-US') })
              : t('Profit on each: {money}', { money: profit.toLocaleString('en-US') })}
          </p>
        )}
        <label>
          {t('Group')}
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            {groups.map((c) => (
              <option key={c} value={c}>
                {tWord(c)}
              </option>
            ))}
          </select>
        </label>
        <label>{t('Picture')}</label>
        <div className="chiprow">
          {pictures.map((p) => (
            <button key={p} type="button" className={emoji === p ? 'chip active emoji-chip' : 'chip emoji-chip'} onClick={() => setEmoji(p)}>
              {p}
            </button>
          ))}
        </div>
        <button className="primary-button" type="submit" disabled={!canSave}>
          {t('Save')}
        </button>
      </form>
    </div>
  );
}
