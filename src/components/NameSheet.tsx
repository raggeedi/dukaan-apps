import { useState } from 'react';
import { useQuery } from '@powersync/react';
import { t, type Text } from '../i18n/i18n';
import { shopId } from '../db/database';
import type { Shop } from '../db/schema';
import { countryOfShop } from '../lib/countries';
import {
  asksCompany, asksSize, cleanSize, companiesOf, firstKinds, joinChoices, kindById, looseUnits, photoGroups, sizesOf, usedBefore, usualUnit, writeName,
} from '../lib/productNames';
import { searchPhotos, type ShopPhoto } from '../lib/shopPhotos';
import { isMeatShop } from '../lib/meat';
import type { Unit } from '../lib/units';

// What the sheet hands back: the name, and how it is sold when that was tapped.
export type MadeName = { name: string; kind?: string; unit?: Unit };

type Step = 'kind' | 'company' | 'size';
const TITLE: Record<Step, Text> = { kind: 'What is it?', company: 'Which company?', size: 'What size?' };
const LOOSE: Partial<Record<Unit, Text>> = { kg: 'Loose, by the kg', metre: 'Loose, by the metre', yard: 'Loose, by the yard' };

// One thing to tap: its picture with its name under it.
export function KindTile({ kind, onPick }: { kind: ShopPhoto; onPick: (id: string) => void }) {
  return (
    <button type="button" onClick={() => onPick(kind.id)}>
      <img src={kind.url} alt="" loading="lazy" />
      <small>{t(kind.label)}</small>
    </button>
  );
}

// A box to type a choice that is not in the list, with its button.
function OwnChoice({ hint, onAdd }: { hint: Text; onAdd: (text: string) => void }) {
  const [text, setText] = useState('');
  const add = () => text.trim() && onAdd(text.trim());
  return (
    <div className="count-row own-choice">
      <input
        value={text}
        maxLength={30}
        placeholder={t(hint)}
        aria-label={t(hint)}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          add();
        }}
      />
      <button type="button" className="secondary-button" disabled={!text.trim()} onClick={add}>
        {t('Next')}
      </button>
    </div>
  );
}

// Makes a product's name by tapping: what is it → which company → what size.
// Steps that don't fit the thing are skipped (onions have no company).
export function NameSheet({ startKind = '', onDone, onClose }: { startKind?: string; onDone: (made: MadeName) => void; onClose: () => void }) {
  const firstStep = (id: string): Step => (asksCompany(id) ? 'company' : 'size');
  const [kind, setKind] = useState(startKind);
  const [company, setCompany] = useState('');
  const [step, setStep] = useState<Step>(startKind ? firstStep(startKind) : 'kind');
  const [search, setSearch] = useState('');

  const { data: shops } = useQuery<Shop>('SELECT * FROM shops WHERE id = ?', [shopId()]);
  const { data: products } = useQuery<{ name: string }>('SELECT name FROM products WHERE archived_at IS NULL');
  const used = usedBefore(kind, products.map((p) => p.name));
  // Sizes the shop typed come first; the usual ones always keep their place.
  const usual = sizesOf(kind);
  const sizes = joinChoices(used.sizes.filter((s) => !usual.includes(s)), usual);

  const finish = (id: string, made: { company?: string; size?: string; unit?: Unit }) =>
    onDone({ kind: id, unit: made.unit, name: writeName({ kind: id, company: made.company ?? '', size: made.size ?? '' }) });

  function pickKind(id: string) {
    if (!asksCompany(id) && !asksSize(id)) return finish(id, { unit: usualUnit(id) });
    setKind(id);
    setCompany('');
    setStep(firstStep(id));
  }
  function pickCompany(name: string) {
    if (!asksSize(kind)) return finish(kind, { company: name });
    setCompany(name);
    setStep('size');
  }
  // A packet of a size is counted by the piece.
  const pickSize = (size: string) => finish(kind, { company, size, unit: 'piece' });

  const back = () => setStep(step === 'size' && asksCompany(kind) ? 'company' : 'kind');

  const grid = (kinds: ShopPhoto[]) => (
    <div className="food-photo-grid">
      {kinds.map((k) => (
        <KindTile key={k.id} kind={k} onPick={pickKind} />
      ))}
    </div>
  );
  const chips = (list: string[], pick: (text: string) => void) => (
    <div className="tap-grid">
      {list.map((text) => (
        <button type="button" key={text} onClick={() => pick(text)}>
          {text}
        </button>
      ))}
    </div>
  );

  const typed = search.trim();
  const hits = typed ? searchPhotos(typed) : [];
  const photo = kindById(kind);

  return (
    <div
      className="sheet-backdrop top"
      onClick={(e) => {
        e.stopPropagation(); // the form behind stays open
        onClose();
      }}
    >
      <div className="sheet name-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{t(TITLE[step])}</h2>
          <button type="button" className="link-button" onClick={step === 'kind' ? onClose : back}>
            {step === 'kind' ? t('Close') : t('Back')}
          </button>
        </div>

        {step !== 'kind' && photo && (
          <div className="name-so-far">
            <img src={photo.url} alt="" />
            <b>{writeName({ kind, company, size: '' })} …</b>
          </div>
        )}

        {step === 'kind' && (
          <>
            <input
              className="pic-search"
              type="search"
              placeholder={t(isMeatShop() ? 'Search, e.g. liver' : 'Search, e.g. sugar')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {typed ? (
              <>
                {grid(hits)}
                {hits.length === 0 && (
                  <button type="button" className="photo-button" onClick={() => onDone({ name: typed })}>
                    {t('Not in the list. Use “{name}” as the name', { name: typed })}
                  </button>
                )}
              </>
            ) : (
              <>
                {!isMeatShop() && (
                  <>
                    <h3>{t('Sold most')}</h3>
                    {grid(firstKinds())}
                  </>
                )}
                {photoGroups().map((g) => (
                  <div key={g.title}>
                    <h3>{t(g.title)}</h3>
                    {grid(g.photos)}
                  </div>
                ))}
              </>
            )}
          </>
        )}

        {step === 'company' && (
          <>
            {chips(joinChoices(used.companies, companiesOf(kind, countryOfShop(shops[0]))), pickCompany)}
            <OwnChoice key="company" hint="Another company" onAdd={pickCompany} />
            <button type="button" className="secondary-button" onClick={() => pickCompany('')}>
              {t('No company')}
            </button>
          </>
        )}

        {step === 'size' && (
          <>
            {chips(sizes, pickSize)}
            {looseUnits(kind).map((unit) => (
              <button type="button" key={unit} className="secondary-button" onClick={() => finish(kind, { company, unit })}>
                {t(LOOSE[unit]!)}
              </button>
            ))}
            <OwnChoice key="size" hint="Another size, e.g. 750ml" onAdd={(text) => pickSize(cleanSize(text))} />
            <button type="button" className="secondary-button" onClick={() => pickSize('')}>
              {t('No size')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
