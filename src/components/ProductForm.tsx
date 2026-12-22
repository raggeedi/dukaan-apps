import { useState } from 'react';
import { archiveProduct, createProduct, updateProduct } from '../stock/stockActions';
import { useSession } from '../session/SessionContext';
import { BarcodeScanner } from './LazyBarcodeScanner';
import { PicturePicker } from './PicturePicker';
import { CategoryPicker } from './CategoryPicker';
import { ProductPic } from './ProductPic';
import { db } from '../db/database';
import type { Product } from '../db/schema';
import { UNITS, isMeasuredUnit, stockText, type Unit } from '../lib/units';
import { categoryEmoji, categoryLabel } from '../lib/categories';
import { fromMinor, moneyInputMode, toMinor } from '../lib/money';
import { t, type Text } from '../i18n/i18n';
import { useBusy } from '../lib/useBusy';

type Props = {
  onClose: () => void;
  initialBarcode?: string; // filled in when you scanned a code that no product has yet
  // Editing a product that is already there (with its stock, only to show it).
  product?: Product & { on_hand?: number };
};

// The words for each unit, on the "Sold by" buttons and the price labels.
const UNIT_LABEL: Record<Unit, Text> = { piece: 'Piece', kg: 'Kg', metre: 'Metre', yard: 'Yard' };
const PRICE_LABEL: Record<Unit, Text> = { piece: 'Selling price', kg: 'Price for 1 kg', metre: 'Price for 1 metre', yard: 'Price for 1 yard' };
const COST_LABEL: Record<Unit, Text> = { piece: 'Buying price', kg: 'Buying price / kg', metre: 'Buying price / metre', yard: 'Buying price / yard' };
const NAME_HINT: Record<Unit, Text> = { piece: 'e.g. Rice 1kg packet', kg: 'e.g. Rice', metre: 'e.g. Curtain cloth', yard: 'e.g. Turkish carpet' };
const UNIT_SHORT: Record<Unit, string> = { piece: '', kg: 'kg', metre: 'm', yard: 'yard' };

// The New product form (Stock screen, Sell screen), and the same form filled
// in to edit a product: picture, name, how it is sold, prices, category,
// barcode, when to warn. Delete is at the bottom when editing.
export function ProductForm({ onClose, initialBarcode = '', product }: Props) {
  const editing = !!product;
  const { isOwner } = useSession(); // only the owner sees buying prices
  // Each box on the form has its own piece of state.
  const [name, setName] = useState(product?.name ?? '');
  const [unit, setUnit] = useState<Unit>((UNITS as string[]).includes(product?.unit ?? '') ? (product!.unit as Unit) : 'piece');
  const measured = isMeasuredUnit(unit);
  const [price, setPrice] = useState(fromMinor(product?.price));
  const [costPrice, setCostPrice] = useState(fromMinor(product?.cost_price));
  const [category, setCategory] = useState(product?.category || 'Food');
  const [emoji, setEmoji] = useState(product?.emoji ?? '📦');
  const [photo, setPhoto] = useState<string | null>(product?.photo ?? null);
  const [barcode, setBarcode] = useState(product?.barcode ?? initialBarcode);
  const [startingStock, setStartingStock] = useState('0');
  const [lowStockAt, setLowStockAt] = useState(String(product?.low_stock_at ?? 5));
  const [scanning, setScanning] = useState(false);
  const [barcodeNote, setBarcodeNote] = useState('');
  const [picking, setPicking] = useState<'none' | 'picture' | 'category'>('none');
  const [sureDelete, setSureDelete] = useState(false);

  // Called when the camera reads a barcode. We also check that no
  // other product already has this barcode.
  async function gotBarcode(code: string) {
    setScanning(false);
    setBarcode(code);
    await checkBarcode(code);
  }

  // Warns when another product already has this barcode (scanned or typed).
  // Returns true when it does.
  async function checkBarcode(code: string) {
    const same = code.trim()
      ? await db.getOptional<{ name: string }>(
          'SELECT name FROM products WHERE barcode = ? AND id != ? AND archived_at IS NULL',
          [code.trim(), product?.id ?? ''],
        )
      : null;
    setBarcodeNote(same ? t('Careful: {name} already has this barcode.', { name: same.name }) : '');
    return !!same;
  }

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
    // Pieces are whole numbers; kg, metres and yards can be fractions (24.5 kg).
    // Never below 0: a "-" typed by mistake must not make stock or prices negative.
    const amount = (text: string) => Math.max(0, measured ? Number(text) || 0 : Math.round(Number(text) || 0));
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
    if (product) await updateProduct(product.id, details, isOwner);
    else await createProduct({ ...details, startingStock: amount(startingStock) });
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

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet form" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="sheet-header">
          <h2>{editing ? t('Edit product') : t('New product')}</h2>
          <button type="button" className="link-button" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>

        <button type="button" className="pic-row" onClick={() => setPicking('picture')}>
          <span className="pic-wrap">
            <ProductPic product={{ name, emoji, photo }} />
            <em>✏️</em>
          </span>
          <span>
            <b>{t('Picture')}</b>
            <small>{t('Tap to change the picture')}</small>
          </span>
        </button>

        <label>
          {t('Name')} *
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t(NAME_HINT[unit])} autoFocus={!editing} />
        </label>
        <label>
          {t('Sold by')}
          <div className="unit-grid">
            {UNITS.map((u) => (
              <button type="button" key={u} className={unit === u ? 'active' : ''} onClick={() => setUnit(u)}>
                {t(UNIT_LABEL[u])}
              </button>
            ))}
          </div>
        </label>
        <div className="form-row">
          <label>
            {t(PRICE_LABEL[unit])} *
            <input type="number" inputMode={moneyInputMode()} step="any" value={price} onChange={(e) => setPrice(e.target.value)} />
          </label>
          {isOwner && (
            <label>
              {t(COST_LABEL[unit])}
              <input
                type="number"
                inputMode={moneyInputMode()}
                step="any"
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                placeholder={t('for profit')}
              />
            </label>
          )}
        </div>
        <div className="form-row">
          <label>
            {t('Category')}
            <button type="button" className="select-like" onClick={() => setPicking('category')}>
              {categoryEmoji(category)} {categoryLabel(category)}
            </button>
          </label>
          <label>
            {measured ? t('Warn at or below ({unit})', { unit: UNIT_SHORT[unit] }) : t('Warn when at or below')}
            <input
              type="number"
              inputMode={measured ? 'decimal' : 'numeric'}
              step="any"
              value={lowStockAt}
              onChange={(e) => setLowStockAt(e.target.value)}
            />
          </label>
        </div>
        <label>
          {t('Barcode')}
          <div className="input-with-button">
            <input
              value={barcode}
              onChange={(e) => {
                setBarcode(e.target.value);
                setBarcodeNote('');
              }}
              onBlur={(e) => void checkBarcode(e.target.value)}
              // A USB scanner types the code and presses Enter: that must
              // not save a half-filled form.
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void checkBarcode(e.currentTarget.value);
                }
              }}
              placeholder={t('optional')}
            />
            <button type="button" className="scan-button" onClick={() => setScanning(true)} aria-label={t('Scan barcode')}>
              📷
            </button>
          </div>
        </label>
        {barcodeNote && <p className="form-warning">{barcodeNote}</p>}

        {editing ? (
          <p className="sheet-note">
            {t('Stock now: {qty}. To change it, use Restock.', { qty: stockText(product?.on_hand ?? 0, unit) })}
          </p>
        ) : (
          <label>
            {measured ? t('Starting stock ({unit})', { unit: UNIT_SHORT[unit] }) : t('Starting stock')}
            <input
              type="number"
              inputMode={measured ? 'decimal' : 'numeric'}
              step="any"
              value={startingStock}
              onChange={(e) => setStartingStock(e.target.value)}
            />
          </label>
        )}

        <button className="primary-button" type="submit" disabled={!canSave || saving.busy}>
          {editing ? t('Save changes') : t('Save product')}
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
      {picking === 'category' && <CategoryPicker value={category} onPick={setCategory} onClose={() => setPicking('none')} />}
    </div>
  );
}
