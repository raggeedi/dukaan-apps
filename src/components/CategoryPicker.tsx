import { useState } from 'react';
import { CATEGORIES, categoryEmoji, categoryLabel } from '../lib/categories';
import { MEAT_CATEGORIES, isMeatShop } from '../lib/meat';
import { shopCategories } from '../lib/shopMoney';
import { addShopCategory } from '../settings/settingsActions';
import { useSession } from '../session/SessionContext';
import { t } from '../i18n/i18n';

type Props = { value: string; onPick: (category: string) => void; onClose: () => void };

// "Choose a category": the ready-made ones, the shop's own, and (owner only)
// a box to add a new one, e.g. "Bakhuur".
export function CategoryPicker({ value, onPick, onClose }: Props) {
  const { isOwner } = useSession();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  // A meat shop chooses from its own groups only.
  const ready = isMeatShop() ? MEAT_CATEGORIES : CATEGORIES.map((c) => c.id);
  const own = shopCategories().filter((c) => !ready.includes(c));
  // A product may have an old category that is in neither list: show it too.
  const extra = value && !ready.includes(value) && !own.includes(value) ? [value] : [];
  const all = [...ready, ...own, ...extra];

  function pick(c: string) {
    onPick(c);
    onClose();
  }

  async function addOwn() {
    const clean = name.trim();
    if (!clean) return;
    await addShopCategory(clean);
    pick(clean);
  }

  return (
    <div className="sheet-backdrop top" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{t('Choose a category')}</h2>
          <button type="button" className="link-button" onClick={onClose}>
            {t('Close')}
          </button>
        </div>
        <div className="cat-grid">
          {all.map((c) => (
            <button type="button" key={c} className={c === value ? 'active' : ''} onClick={() => pick(c)}>
              <span>{categoryEmoji(c)}</span>
              {categoryLabel(c)}
            </button>
          ))}
        </div>
        {isOwner &&
          (adding ? (
            <div className="count-row" style={{ marginTop: 12 }}>
              <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder={isMeatShop() ? '' : t('e.g. Bakhuur')} />
              <button type="button" className="secondary-button" disabled={!name.trim()} onClick={addOwn}>
                {t('Add')}
              </button>
            </div>
          ) : (
            <button type="button" className="photo-button" style={{ marginTop: 12 }} onClick={() => setAdding(true)}>
              + {t('Add your own category')}
            </button>
          ))}
      </div>
    </div>
  );
}
