import { useEffect, useRef, useState } from 'react';
import { costTooHigh } from '../stock/costWarning';
import { archiveProduct, createProduct, sameProductName, updateProduct } from '../stock/stockActions';
import { useSession } from '../session/SessionContext';
import { BarcodeScanner } from './LazyBarcodeScanner';
import { PicturePicker } from './PicturePicker';
import { CategoryPicker } from './CategoryPicker';
import { KindTile, NameSheet, type MadeName } from './NameSheet';
import { ProductPic } from './ProductPic';
import { LinkBarcodeSheet } from './LinkBarcodeSheet';
import { NO_PICTURE, photoForName } from '../lib/shopPhotos';
import { db, isOnlineShop } from '../db/database';
import { findBarcodeName, sameBarcodes, sharedBarcodeKey } from '../lib/barcodeNames';
import { onScan } from '../lib/scanGuard';
import { COMMON_KINDS, categoryOf, nameInMyLanguage, oneTap, readName, usualUnit, writeName } from '../lib/productNames';
import { isMeatShop, meatKind } from '../lib/meat';
import { hasStock } from '../meat/noStock';
import type { Product } from '../db/schema';
import { MAX_QTY, UNITS, isMeasuredUnit, stockText, type Unit } from '../lib/units';
import { categoryEmoji, categoryLabel } from '../lib/categories';
import { fromMinor, moneyInputMode, toMinor, typedMoney } from '../lib/money';
import { t, type Text } from '../i18n/i18n';
import { useBusy } from '../lib/useBusy';

export type ProductFormProps = {
  onClose: () => void;
  initialBarcode?: string; // filled in when you scanned a code that no product has yet
  // The form opened by itself because that code was just scanned.
  scanned?: boolean;
  onSaved?: () => void; // a new product was saved
  onLinked?: (name: string) => void; // the scanned code was put on a product already in the list
  // Editing a product that is already there (with its stock, only to show it).
  product?: Product & { on_hand?: number };
  ready?: string; // a meat shop's own thing (meat.ts): only the price is left to write
};

// The words for each unit, on the "Sold by" buttons and the price labels.
const UNIT_LABEL: Record<Unit, Text> = { piece: 'Piece', kg: 'Kg', metre: 'Metre', yard: 'Yard', litre: 'Litre' };
const PRICE_LABEL: Record<Unit, Text> = { piece: 'Selling price', kg: 'Price for 1 kg', metre: 'Price for 1 metre', yard: 'Price for 1 yard', litre: 'Price for 1 litre' };
const COST_LABEL: Record<Unit, Text> = { piece: 'Buying price', kg: 'Buying price / kg', metre: 'Buying price / metre', yard: 'Buying price / yard', litre: 'Buying price / litre' };
const NAME_HINT: Record<Unit, Text> = { piece: 'e.g. Rice 1kg packet', kg: 'e.g. Rice', metre: 'e.g. Curtain cloth', yard: 'e.g. Turkish carpet', litre: 'e.g. Camel milk' };
const UNIT_SHORT: Record<Unit, string> = { piece: '', kg: 'kg', metre: 'm', yard: 'yard', litre: 'L' };

// On a computer the cursor starts in the name box. On a phone that would open
// the keyboard on top of the things to tap.
const hasKeyboard = () => window.matchMedia('(pointer: fine)').matches;

// The New product form (Stock screen, Sell screen), and the same form filled
// in to edit a product: picture, name, how it is sold, prices, category,
// barcode, when to warn. Delete is at the bottom when editing.
export function ProductForm({ onClose, initialBarcode = '', scanned = false, onSaved, onLinked, product, ready = '' }: ProductFormProps) {
  const editing = !!product;
  const { isOwner } = useSession(); // only the owner sees buying prices
  const meatShop = isMeatShop(); // meat is sold by the kg; a scanned packet is a piece
  // A meat shop has no yards or barcodes, and other shops no litres, unless
  // this product already uses one.
  const notHere: Unit[] = meatShop ? ['metre', 'yard'] : ['litre'];
  const units = UNITS.filter((u) => !notHere.includes(u) || u === product?.unit);
  const showBarcode = !meatShop || !!product?.barcode || initialBarcode !== '';
  // Each box on the form has its own piece of state.
  const kind = meatKind(ready);
  const [name, setName] = useState(product?.name ?? (kind ? writeName({ kind: kind.id, company: '', size: '' }) : ''));
  const [unit, setUnit] = useState<Unit>((UNITS as string[]).includes(product?.unit ?? '') ? (product!.unit as Unit) : meatShop && !editing && !initialBarcode ? (kind?.unit ?? 'kg') : 'piece');
  const measured = isMeasuredUnit(unit);
  const [price, setPrice] = useState(fromMinor(product?.price));
  const [costPrice, setCostPrice] = useState(fromMinor(product?.cost_price));
  const [category, setCategory] = useState(product?.category || (kind?.category ?? (meatShop ? 'Fish & other' : 'Food')));
  // Goat, beef and camel in a meat shop: no stock and no buying price (what the
  // animals cost is written as a cost). Chicken, fish and milk have both.
  const noStock = !hasStock({ name, category });
  const [emoji, setEmoji] = useState(product?.emoji ?? NO_PICTURE);
  const [photo, setPhoto] = useState<string | null>(product?.photo ?? null);
  const [barcode, setBarcode] = useState(product?.barcode ?? initialBarcode);
  const [startingStock, setStartingStock] = useState(''); // empty = 0
  const [lowStockAt, setLowStockAt] = useState(String(product?.low_stock_at ?? (kind ? 2 : 5)));
  const [scanning, setScanning] = useState(false);
  const [barcodeNote, setBarcodeNote] = useState('');
  const [picking, setPicking] = useState<'none' | 'picture' | 'category' | 'link' | 'name'>('none');
  // Making the name by tapping: the thing tapped in the row ('' = choose from all).
  const [nameKind, setNameKind] = useState('');
  const categoryPicked = useRef(false); // chosen by hand: the name doesn't change it
  const [sureDelete, setSureDelete] = useState(false);
  // The name filled in from the list all shops share ('' = none).
  const [sharedName, setSharedName] = useState('');
  const nameNow = useRef(name); // the name box right now, also after waiting for the list
  nameNow.current = name;
  const nameBox = useRef<HTMLInputElement>(null);
  const priceBox = useRef<HTMLInputElement>(null);
  const askedFor = useRef(''); // the barcode whose name we want now
  const [scanNote, setScanNote] = useState('');

  // A new product: fill in the name other shops gave this barcode. It never
  // replaces a name that was typed here.
  async function suggestName(code: string) {
    if (editing) return;
    askedFor.current = code;
    const shared = await findBarcodeName(code).catch(() => null);
    if (askedFor.current !== code) return; // another barcode was put in meanwhile
    const found = shared && nameInMyLanguage(shared);
    const typed = nameNow.current.trim() !== '' && nameNow.current !== sharedName;
    if (typed || (!found && !sharedName)) return;
    setName(found ?? '');
    setSharedName(found ?? '');
    const kind = found && readName(found)?.kind;
    if (kind) fitCategory(kind);
    // The price is what is left to type. (A late name must not pull the cursor
    // out of another box, or a buying price would end up in the price.)
    const at = document.activeElement;
    const otherBox = at instanceof HTMLInputElement && at.form === priceBox.current?.form && at !== nameBox.current;
    if (found && scanned && !otherBox) priceBox.current?.focus();
  }
  function fitCategory(kind: string) {
    if (!categoryPicked.current) setCategory(categoryOf(kind));
  }

  function pickCategory(c: string) {
    categoryPicked.current = true;
    setCategory(c);
  }

  // The name made by tapping. The price is what is left to type.
  function gotName(made: MadeName) {
    setName(made.name);
    setSharedName('');
    if (made.kind) fitCategory(made.kind);
    // Hammers after loose rice: back to the piece.
    if (made.kind) setUnit(made.unit ?? 'piece');
    setPicking('none');
    priceBox.current?.focus();
  }

  // A thing with no company and no size to choose is done in one tap.
  function tapKind(kind: string) {
    if (kind && oneTap(kind)) return gotName({ kind, unit: usualUnit(kind), name: writeName({ kind, company: '', size: '' }) });
    setNameKind(kind);
    setPicking('name');
  }

  useEffect(() => {
    if (initialBarcode) void suggestName(initialBarcode);
  }, []);

  // A USB scan while the form is open: it fills an empty barcode box. The next
  // product's code must not change this one.
  const scannedHere = useRef<(code: string) => void>(() => {});
  scannedHere.current = (code) => {
    if (!showBarcode || sameBarcodes(barcode).includes(code)) return;
    if (barcode.trim()) setScanNote(t('Save this product first, then scan the next one.'));
    else void gotBarcode(code);
  };
  useEffect(() => onScan((code) => scannedHere.current(code)), []);

  // Called when the camera reads a barcode. We also check that no
  // other product already has this barcode.
  async function gotBarcode(text: string) {
    const code = text.trim();
    setScanning(false);
    setScanNote('');
    setBarcode(code);
    await checkBarcode(code);
    await suggestName(code);
  }

  // Warns when another product already has this barcode (scanned or typed).
  // Returns true when it does.
  async function checkBarcode(code: string) {
    const same = code.trim()
      ? await db.getOptional<{ name: string }>(
          'SELECT name FROM products WHERE barcode IN (?, ?, ?, ?) AND id != ? AND archived_at IS NULL',
          [...sameBarcodes(code), product?.id ?? ''],
        )
      : null;
    setBarcodeNote(same ? t('Careful: {name} already has this barcode.', { name: same.name }) : '');
    return !!same;
  }

  // A product with the typed name is there already: asked once.
  const [asked, setAsked] = useState({ name: '', found: '' });
  const sameName = asked.name === name.trim() ? asked.found : '';
  const costWarning = costTooHigh(toMinor(costPrice), toMinor(price), unit);

  // The Save button only works once the two required boxes are filled.
  const canSave = name.trim() !== '' && toMinor(price) > 0;

  // One save at a time: a double tap must not add the product twice.
  const saving = useBusy();

  async function save(e: React.FormEvent) {
    e.preventDefault(); // Stop the browser reloading the page on submit.
    if (!canSave) return;
    await saving.run(() => saveNow());
  }

  async function saveNow() {
    // A barcode another product has: say so first. A second tap saves anyway.
    if (!barcodeNote && (await checkBarcode(barcode))) return;
    // The same for its name (not for one that kept the name it had).
    if (!sameName && name.trim() !== product?.name) {
      const found = await sameProductName(name, product?.id);
      setAsked({ name: name.trim(), found });
      // Busy for a moment: a double tap must not go past the question.
      if (found) return void (await new Promise((done) => setTimeout(done, 600)));
    }
    // Pieces are whole numbers; kg, metres and yards can be fractions (24.5 kg).
    // Never below 0: a "-" typed by mistake must not make stock or prices negative.
    const amount = (text: string) => Math.min(MAX_QTY, Math.max(0, measured ? Number(text) || 0 : Math.round(Number(text) || 0)));
    const details = {
      name: name.trim(),
      unit,
      price: toMinor(price),
      costPrice: costPrice === '' ? null : Math.max(0, toMinor(costPrice)),
      category,
      emoji: emoji.trim(),
      photo,
      barcode: barcode.trim(),
      lowStockAt: amount(lowStockAt),
    };
    if (product) await updateProduct(product, details, isOwner && !noStock);
    else {
      await createProduct({ ...details, costPrice: noStock ? null : details.costPrice, startingStock: noStock ? 0 : amount(startingStock) });
      onSaved?.();
    }
    onClose();
  }

  async function remove() {
    if (!product) return;
    if (!sureDelete) {
      setSureDelete(true); // the first tap asks to be sure
      return;
    }
    await archiveProduct(product.id);
    onClose();
  }

  // No picture was chosen, so the app shows the one that fits the name.
  const fromName = !photo && (!emoji || emoji === NO_PICTURE) && !!photoForName(name);

  return (
    // Only a tap on the dark part itself closes the form: a tap in the scanner
    // or the lists on top of it also arrives here.
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="sheet form" onSubmit={save}>
        <div className="sheet-header">
          <h2>{editing ? t('Edit product') : t('New product')}</h2>
          <button type="button" className="link-button" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>

        {scanned && (
          <div className="new-code">
            <b>{t('New barcode {code}', { code: initialBarcode })}</b>
            <p>{t('Write the name and price once. Next time you scan it, the app finds the product and its picture.')}</p>
            <button type="button" className="secondary-button" onClick={() => setPicking('link')}>
              {t('It is already in my list')}
            </button>
          </div>
        )}

        <button type="button" className="pic-row" onClick={() => setPicking('picture')}>
          <span className="pic-wrap">
            <ProductPic product={{ name, emoji, photo }} />
            <em>✏️</em>
          </span>
          <span>
            <b>{t('Picture')}</b>
            <small>{fromName ? t('Picked from the name. Tap to change it.') : t('Tap to change the picture')}</small>
          </span>
        </button>

        {!editing && !meatShop && !(sharedName && name === sharedName) && (
          <div className="name-taps">
            <b>👆 {t('Tap to make the name')}</b>
            <div className="name-row">
              {COMMON_KINDS.map((k) => (
                <KindTile key={k.id} kind={k} onPick={tapKind} />
              ))}
            </div>
            <button type="button" className="secondary-button" onClick={() => tapKind('')}>
              🔍 {t('All things')}
            </button>
          </div>
        )}

        <label>
          {t('Name')} *
          <input ref={nameBox} value={name} onChange={(e) => setName(e.target.value)} placeholder={t(meatShop ? 'e.g. Goat liver' : NAME_HINT[unit])} autoFocus={!editing && !kind && hasKeyboard()} />
        </label>
        {sharedName && name === sharedName && (
          <p className="form-hint">{t('This name comes from other shops. Change it if it is wrong.')}</p>
        )}
        {/* Not a <label>: a tap on its words or a gap would press the first button (Piece). */}
        <div className="field" role="group">
          {t('Sold by')}
          <div className="unit-grid" style={{ gridTemplateColumns: `repeat(${Math.min(units.length, 4)}, minmax(0, 1fr))` }}>
            {units.map((u) => (
              <button type="button" key={u} className={unit === u ? 'active' : ''} onClick={() => setUnit(u)}>
                {t(UNIT_LABEL[u])}
              </button>
            ))}
          </div>
        </div>
        <div className="form-row">
          <label>
            {t(PRICE_LABEL[unit])} *
            <input ref={priceBox} autoFocus={!!kind} type="number" inputMode={moneyInputMode()} step="any" value={price} onChange={(e) => setPrice(typedMoney(e.target.value))} />
          </label>
          {isOwner && !noStock && (
            <label>
              {t(COST_LABEL[unit])}
              <input
                type="number"
                inputMode={moneyInputMode()}
                step="any"
                value={costPrice}
                onChange={(e) => setCostPrice(typedMoney(e.target.value))}
                placeholder={t('for profit')}
              />
            </label>
          )}
        </div>
        {isOwner && !noStock && costWarning && <p className="form-warning">{costWarning}</p>}
        <div className="form-row">
          <label>
            {t('Category')}
            <button type="button" className="select-like" onClick={() => setPicking('category')}>
              {categoryEmoji(category)} {categoryLabel(category)}
            </button>
          </label>
          {!noStock && <label>
            {measured ? t('Warn at or below ({unit})', { unit: UNIT_SHORT[unit] }) : t('Warn when at or below')}
            <input
              type="number"
              inputMode={measured ? 'decimal' : 'numeric'}
              step="any"
              value={lowStockAt}
              onChange={(e) => setLowStockAt(e.target.value)}
            />
          </label>}
        </div>
        {showBarcode && <label>
          {t('Barcode')}
          <div className="input-with-button">
            <input
              data-scan
              value={barcode}
              onChange={(e) => {
                setBarcode(e.target.value);
                setBarcodeNote('');
                setScanNote('');
              }}
              onBlur={(e) => {
                void checkBarcode(e.target.value);
                void suggestName(e.target.value);
              }}
              // A USB scanner types the code and presses Enter: that must
              // not save a half-filled form.
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void checkBarcode(e.currentTarget.value);
                  void suggestName(e.currentTarget.value);
                }
              }}
              placeholder={t('optional')}
            />
            <button type="button" className="scan-button" onClick={() => setScanning(true)} aria-label={t('Scan barcode')}>
              📷
            </button>
          </div>
        </label>}
        {barcodeNote && <p className="form-warning">{barcodeNote}</p>}
        {isOnlineShop() && sharedBarcodeKey(barcode) && (
          <p className="form-hint">{t('Other shops that scan this barcode get this name. Your price and stock stay private.')}</p>
        )}

        {noStock ? null : editing ? (
          <p className="sheet-note">
            {t('Stock now: {qty}. To change it, tap Cancel, then tap the product again.', { qty: stockText(product?.on_hand ?? 0, unit) })}
          </p>
        ) : (
          <label>
            {measured ? t('Starting stock ({unit})', { unit: UNIT_SHORT[unit] }) : t('Starting stock')}
            <input
              type="number"
              inputMode={measured ? 'decimal' : 'numeric'}
              step="any"
              value={startingStock}
              placeholder="0"
              onChange={(e) => setStartingStock(e.target.value)}
            />
          </label>
        )}

        {scanNote && <p className="form-warning">{scanNote}</p>}
        {sameName && <p className="form-warning">{t('You already have {name}. Save again only if this is something else.', { name: sameName })}</p>}
        <button className="primary-button" type="submit" disabled={!canSave || saving.busy}>
          {/* Grey: says what is missing. */}
          {name.trim() === '' ? t('Write the name') : toMinor(price) <= 0 ? t('Write the price') : editing ? t('Save changes') : t('Save product')}
        </button>

        {editing && isOwner && (
          <>
            <button type="button" className={sureDelete ? 'danger-button' : 'danger-link'} onClick={remove}>
              🗑️ {sureDelete ? t('Yes, delete {name}', { name: product!.name }) : t('Delete product')}
            </button>
            <p className="sheet-note center">{t('Old sales and reports keep this product’s name.')}</p>
          </>
        )}
      </form>
      {scanning && <BarcodeScanner onFound={gotBarcode} onClose={() => setScanning(false)} />}
      {picking === 'picture' && (
        <PicturePicker
          emoji={emoji}
          hasPhoto={!!photo}
          onPickEmoji={(e) => {
            setEmoji(e);
            setPhoto(null);
          }}
          onPhoto={setPhoto}
          onClose={() => setPicking('none')}
        />
      )}
      {picking === 'link' && (
        <LinkBarcodeSheet
          barcode={initialBarcode}
          onLinked={(linked) => {
            onLinked?.(linked);
            onClose();
          }}
          onClose={() => setPicking('none')}
        />
      )}
      {picking === 'name' && <NameSheet startKind={nameKind} onDone={gotName} onClose={() => setPicking('none')} />}
      {picking === 'category' && <CategoryPicker value={category} onPick={pickCategory} onClose={() => setPicking('none')} />}
    </div>
  );
}
