import { useState, type ReactNode } from 'react';
import meatPhoto from '../assets/meat-shop.jpg';
import { MoneySign } from '../components/MoneySign';
import { foodName } from '../lib/foodNames';
import { MEAT_CATEGORIES, MEAT_KINDS, keepTypedPrices, saveSells, typedPrices, type MeatKind, type Sells } from '../lib/meat';
import { moneyInputMode, toMinor, typedMoney } from '../lib/money';
import { categoryEmoji, categoryLabel } from '../lib/categories';
import { kindById, writeName } from '../lib/productNames';
import { unitWord } from '../lib/units';
import { useBusy } from '../lib/useBusy';
import { t, tn, type Text } from '../i18n/i18n';
import { saveReadyList, setMeatShop } from './meatActions';

const CHOICES: { id: Sells; icon: ReactNode; name: Text; text: Text }[] = [
  { id: 'meat', icon: <img src={meatPhoto} alt="" />, name: 'Meat', text: 'Beef, goat, camel, chicken and fish are ready. You only type your prices.' },
  { id: 'all', icon: '🛒', name: 'Many things', text: 'Food, drinks, soap and more. You scan or add your products.' },
];

// "What do you sell?": at sign-up, and on the Sell screen of an empty shop.
export function SellsPicker({ value, onPick }: { value?: Sells; onPick: (sells: Sells) => void }) {
  return (
    <div className="business-types">
      {CHOICES.map((c) => (
        <button key={c.id} type="button" className={`business-type${value === c.id ? ' active' : ''}`} onClick={() => onPick(c.id)}>
          <span className="business-icon">{c.icon}</span>
          <span className="business-text">
            <strong>{t(c.name)}</strong>
            <small>{t(c.text)}</small>
          </span>
        </button>
      ))}
    </div>
  );
}

// The Sell screen of a shop with no products yet (owner only): asks what the
// shop sells, and gives a meat shop its ready list. Nothing for other shops.
type StartProps = { sells: Sells | null; onPick: (sells: Sells | null) => void; onMessage: (text: string) => void };
export function StartList({ sells, onPick, onMessage }: StartProps) {
  function pick(next: Sells | null) {
    saveSells(next);
    onPick(next);
    // Saved with the shop, so its other phones know it too. Back to the
    // question: not a meat shop any more, and not yet anything else.
    void setMeatShop(next === 'meat')
      .then(() => next === null && saveSells(null))
      .catch((error) => console.error('What the shop sells could not be saved:', error));
  }
  if (sells === 'all') return null;
  if (sells === 'meat') return <ReadyList onMessage={onMessage} onBack={() => pick(null)} />;
  return (
    <div className="card start-card">
      <strong className="card-title">{t('What do you sell?')}</strong>
      <SellsPicker onPick={pick} />
    </div>
  );
}

// Every kind of meat with a box for its price. What gets no price is not added.
function ReadyList({ onMessage, onBack }: { onMessage: (text: string) => void; onBack: () => void }) {
  const [prices, setPrices] = useState(typedPrices);
  const saving = useBusy();
  const typed = (k: MeatKind) => prices[k.id] ?? { price: '', unit: k.unit };
  const priced = MEAT_KINDS.filter((k) => toMinor(typed(k).price) > 0);

  function change(k: MeatKind, part: Partial<ReturnType<typeof typed>>) {
    const next = { ...prices, [k.id]: { ...typed(k), ...part } };
    setPrices(next);
    keepTypedPrices(next); // still there after a look at another tab
  }

  async function save() {
    try {
      const added = await saveReadyList(
        priced.map((k) => ({
          name: writeName({ kind: k.id, company: '', size: '' }),
          unit: typed(k).unit,
          price: toMinor(typed(k).price),
          category: k.category,
        })),
      );
      keepTypedPrices({}); // done with
      window.scrollTo(0, 0); // from the end of the long list to the first product
      onMessage(tn(added, '{n} product added', '{n} products added'));
    } catch (error) {
      console.error('The ready list could not be saved:', error);
      onMessage(t('The change was not saved. Try again.'));
    }
  }

  return (
    <div className="ready-list">
      <h2>{t('Your prices')}</h2>
      <p className="sheet-note">{t('Type a price for what you sell. Leave the others empty. You can add more any time.')}</p>
      {MEAT_CATEGORIES.map((category) => (
        <section key={category}>
          <h3>
            {categoryEmoji(category)} {categoryLabel(category)}
          </h3>
          {MEAT_KINDS.filter((k) => k.category === category).map((k) => {
            const { price, unit } = typed(k);
            const name = foodName(k.label);
            return (
              <div key={k.id} className={toMinor(price) > 0 ? 'ready-row on' : 'ready-row'}>
                <img src={kindById(k.id)!.url} alt="" loading="lazy" />
                <strong>{name}</strong>
                <label>
                  <MoneySign />
                  <input
                    type="number"
                    inputMode={moneyInputMode()}
                    step="any"
                    min={0}
                    placeholder="0"
                    value={price}
                    aria-label={t('Price of {name}', { name })}
                    onChange={(e) => change(k, { price: typedMoney(e.target.value) })}
                  />
                </label>
                {k.either ? (
                  <button type="button" className="ready-unit" onClick={() => change(k, { unit: unit === 'kg' ? 'piece' : 'kg' })}>
                    / {unit === 'kg' ? unitWord(1, 'kg') : t('piece')} ⇄
                  </button>
                ) : (
                  <span className="ready-unit">/ {unitWord(1, unit)}</span>
                )}
              </div>
            );
          })}
        </section>
      ))}
      {priced.length > 0 && (
        <div className="ready-save">
          <button className="primary-button" disabled={saving.busy} onClick={() => void saving.run(save)}>
            {tn(priced.length, 'Save {n} product', 'Save {n} products')}
          </button>
        </div>
      )}
      <button className="link-button center-link" onClick={onBack}>
        {t('I sell other things')}
      </button>
    </div>
  );
}
