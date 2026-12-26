import { shownEmoji } from '../lib/emoji';
import { foodName, foodNameSql } from '../lib/foodNames';
import { FoodPhotoGrid } from '../components/FoodPhotos';
import { ProductPic } from '../components/ProductPic';
import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Product } from '../db/schema';
import { useSession } from '../session/SessionContext';
import { t, tWord } from '../i18n/i18n';
import { useBusy } from '../lib/useBusy';
import { saveDish, setSoldOut, todayKey } from './restaurantActions';
import { isMeasured } from '../lib/units';
import { archiveProduct, sameProductName } from '../stock/stockActions';
import { fromMinor, moneyInputMode, moneyNumber, toMinor, typedMoney } from '../lib/money';

// Dish groups offered on the form. Groups already used show too.
export const RESTAURANT_CATEGORIES = ['Rice & meat', 'Breakfast', 'Snacks', 'Drinks', 'Other'];

// The Menu tab: every dish with its price. One switch hides a dish that ran out today;
// it comes back by itself tomorrow.
export function MenuScreen() {
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState('All');
  const [editing, setEditing] = useState<Product | 'new' | null>(null);
  const { isOwner } = useSession();
  const today = todayKey();
  const { data: categoryRows } = useQuery<{ category: string }>(
    "SELECT DISTINCT category FROM products WHERE category IS NOT NULL AND category != '' AND archived_at IS NULL ORDER BY category",
  );
  // The last dish of the picked group was deleted or moved: back to All.
  const category = categoryRows.some((c) => c.category === picked) ? picked : 'All';

  const { data: dishes } = useQuery<Product>(
    `SELECT * FROM products WHERE (name LIKE ? OR ${foodNameSql('name')} LIKE ?) AND (? = 'All' OR category = ?) AND archived_at IS NULL ORDER BY category, name`,
    // The name as shown too: "Rice" finds Bariis when the app is in English.
    [`%${search.trim()}%`, `%${search.trim()}%`, category, category],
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
          <button key={c} className={c === category ? 'chip active' : 'chip'} onClick={() => setPicked(c)}>
            {tWord(c)}
          </button>
        ))}
      </div>

      {dishes.length === 0 && <p className="empty">{search ? t('No dishes found.') : isOwner ? t('No dishes yet. Tap + New dish.') : t('No dishes yet.')}</p>}
      <div className="stock-list">
        {dishes.map((d) => {
          const out = d.sold_out_on === today;
          const price = d.price ?? 0;
          return (
            <div key={d.id} className={`stock-row menu-row${out ? ' off' : ''}`}>
              <button className="menu-row-main" onClick={() => isOwner && setEditing(d)} disabled={!isOwner}>
                <ProductPic product={d} className="product-emoji small" />
                <span className="order-row-text">
                  <strong>{foodName(d.name)}</strong>
                  {out ? (
                    <small className="c-neg">{t('Sold out today')}</small>
                  ) : (
                    <small>
                      {t('Price')} {moneyNumber(price)}
                      {isMeasured(d) && ` / ${t('plate')}`}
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

// Add or change a dish: name, how it is sold, price, group and picture.
// No cost: a restaurant's profit is its sales minus the costs it writes down.
function DishForm({ dish, onClose }: { dish: Product | null; onClose: () => void }) {
  const [name, setName] = useState(dish?.name ?? '');
  const [price, setPrice] = useState(dish?.price ? fromMinor(dish.price) : '');
  const [category, setCategory] = useState(dish?.category ?? RESTAURANT_CATEGORIES[0]);
  const [emoji, setEmoji] = useState(dish?.emoji ?? '🍽️');
  const [photo, setPhoto] = useState<string | null>(dish?.photo ?? null);
  const [fromPhoto, setFromPhoto] = useState(''); // the name a tapped food photo gave
  // Sold by the plate (¼, ½, ¾, 1…) like rice and meat, or one by one like chapati and tea.
  const [plate, setPlate] = useState(dish ? isMeasured(dish) : true);
  const canSave = name.trim() !== '' && toMinor(price) > 0;

  const [same, setSame] = useState(''); // a dish with this name is on the Menu already: asked once
  const saving = useBusy(); // a double tap must not add the dish twice
  // Delete asks once more ("Yes, delete …") before the dish goes. Old bills
  // and reports keep its name.
  const [sureDelete, setSureDelete] = useState(false);
  async function remove() {
    if (!dish) return;
    if (!sureDelete) return setSureDelete(true);
    await archiveProduct(dish.id);
    onClose();
  }
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    await saving.run(() => saveAndClose());
  }
  async function saveAndClose() {
    if (!same && name.trim() !== dish?.name) {
      const found = await sameProductName(name, dish?.id);
      setSame(found);
      // Busy for a moment: a double tap must not go past the question.
      if (found) return void (await new Promise((done) => setTimeout(done, 600)));
    }
    await saveDish({
      was: dish ?? undefined,
      name: name.trim(),
      price: toMinor(price),
      costPrice: dish?.cost_price ?? null, // dishes have no cost any more; an old one is kept
      category,
      emoji: emoji.trim(),
      photo,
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
          <input value={name} onChange={(e) => { setName(e.target.value); setSame(''); }} placeholder={t('e.g. Rice and goat meat')} autoFocus={!dish} />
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
          <input inputMode={moneyInputMode()} value={price} onChange={(e) => setPrice(typedMoney(e.target.value))} />
        </label>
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
        <div className="pic-preview">
          <ProductPic product={{ emoji, photo }} />
          {photo && (
            <button type="button" className="link-button" onClick={() => setPhoto(null)}>
              {t('Use emoji instead')}
            </button>
          )}
        </div>
        <small className="sheet-note">{t('Food photos')}</small>
        <FoodPhotoGrid
          onPick={(picture, food) => {
            setPhoto(picture);
            // The picture tapped first: its food is the name, and can be changed.
            if (!dish && (name.trim() === '' || name === fromPhoto)) {
              setName(food);
              setFromPhoto(food);
              setSame('');
            }
          }}
        />
        <small className="sheet-note">{t('or pick one')}</small>
        <div className="chiprow">
          {pictures.filter((p) => shownEmoji(p) === p).map((p) => (
            <button key={p} type="button" className={!photo && emoji === p ? 'chip active emoji-chip' : 'chip emoji-chip'} onClick={() => { setEmoji(p); setPhoto(null); }}>
              {p}
            </button>
          ))}
        </div>
        {same && <p className="form-warning">{t('{name} is on the Menu already. Save again only if this is another dish.', { name: same })}</p>}
        <button className="primary-button" type="submit" disabled={!canSave || saving.busy}>
          {name.trim() === '' ? t('Write the name') : toMinor(price) > 0 ? t('Save') : t('Write the price')}
        </button>
        {dish && (
          <>
            <button type="button" className={sureDelete ? 'danger-button' : 'danger-link'} onClick={remove}>
              🗑️ {sureDelete ? t('Yes, delete {name}', { name: foodName(dish.name) }) : t('Delete dish')}
            </button>
            <p className="sheet-note center">{t('Old bills and reports keep this dish’s name.')}</p>
          </>
        )}
      </form>
    </div>
  );
}
