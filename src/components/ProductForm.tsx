import { useState } from 'react';
import { CATEGORIES } from '../lib/categories';
import { createProduct } from '../stock/stockActions';
import { useSession } from '../session/SessionContext';
import { BarcodeScanner } from './BarcodeScanner';
import { db } from '../db/database';
import type { Unit } from '../lib/units';
import { t, tWord } from '../i18n/i18n';

type Props = {
  onClose: () => void;
  initialBarcode?: string; // filled in when you scanned a code that no product has yet
};

// The "New product" form on the Stock screen.
export function ProductForm({ onClose, initialBarcode = '' }: Props) {
  // Each box on the form has its own piece of state.
  const [name, setName] = useState('');
  // Sold by the piece (bread) or by weight in kg (maize, rice).
  const [unit, setUnit] = useState<Unit>('piece');
  const kg = unit === 'kg';
  const [price, setPrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const { isOwner } = useSession(); // only the owner sees buying prices
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [emoji, setEmoji] = useState('');
  const [barcode, setBarcode] = useState(initialBarcode);
  const [startingStock, setStartingStock] = useState('0');
  const [lowStockAt, setLowStockAt] = useState('5');
  const [scanning, setScanning] = useState(false);
  const [barcodeNote, setBarcodeNote] = useState('');

  // Called when the camera reads a barcode. We also check that no
  // other product already has this barcode.
  async function gotBarcode(code: string) {
    setScanning(false);
    setBarcode(code);
    const same = await db.getOptional<{ name: string }>('SELECT name FROM products WHERE barcode = ?', [code]);
    setBarcodeNote(same ? t('Careful: {name} already has this barcode.', { name: same.name }) : '');
  }

  // The Save button only works once the two required boxes are filled.
  const canSave = name.trim() !== '' && Number(price) > 0;

  async function save(e: React.FormEvent) {
    e.preventDefault(); // Stop the browser reloading the page on submit.
    if (!canSave) return;
    // Pieces are whole numbers; kg can be a fraction (24.5 kg).
    const amount = (text: string) => (kg ? Number(text) || 0 : Math.round(Number(text) || 0));
    await createProduct({
      name: name.trim(),
      unit,
      price: Math.round(Number(price)),
      costPrice: costPrice === '' ? null : Math.round(Number(costPrice)),
      category,
      emoji: emoji.trim(),
      barcode: barcode.trim(),
      startingStock: amount(startingStock),
      lowStockAt: amount(lowStockAt),
    });
    onClose();
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet form" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="sheet-header">
          <h2>{t('New product')}</h2>
          <button type="button" className="link-button" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>

        <label>
          {t('Name')} *
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={kg ? t('e.g. Rice') : t('e.g. Rice 1kg packet')}
            autoFocus
          />
        </label>
        <label>
          {t('Sold by')}
          <div className="segmented">
            <button type="button" className={!kg ? 'active' : ''} onClick={() => setUnit('piece')}>
              {t('Piece')}
            </button>
            <button type="button" className={kg ? 'active' : ''} onClick={() => setUnit('kg')}>
              {t('Weight (kg)')}
            </button>
          </div>
        </label>
        <div className="form-row">
          <label>
            {kg ? t('Price for 1 kg') : t('Selling price')} *
            <input type="number" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} />
          </label>
          {isOwner && (
            <label>
              {kg ? t('Buying price / kg') : t('Buying price')}
              <input
                type="number"
                inputMode="numeric"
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
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {tWord(c)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="form-row">
          <label>
            {t('Emoji')}
            <input value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="📦" maxLength={4} />
          </label>
          <label>
            {t('Barcode')}
            <div className="input-with-button">
              <input value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder={t('optional')} />
              <button type="button" className="scan-button" onClick={() => setScanning(true)} aria-label={t('Scan barcode')}>
                📷
              </button>
            </div>
          </label>
        </div>
        {barcodeNote && <p className="form-warning">{barcodeNote}</p>}
        <div className="form-row">
          <label>
            {kg ? t('Starting stock (kg)') : t('Starting stock')}
            <input
              type="number"
              inputMode={kg ? 'decimal' : 'numeric'}
              step="any"
              value={startingStock}
              onChange={(e) => setStartingStock(e.target.value)}
            />
          </label>
          <label>
            {kg ? t('Warn at or below (kg)') : t('Warn when at or below')}
            <input
              type="number"
              inputMode={kg ? 'decimal' : 'numeric'}
              step="any"
              value={lowStockAt}
              onChange={(e) => setLowStockAt(e.target.value)}
            />
          </label>
        </div>

        <button className="primary-button" type="submit" disabled={!canSave}>
          {t('Save product')}
        </button>
      </form>
      {scanning && <BarcodeScanner onFound={gotBarcode} onClose={() => setScanning(false)} />}
    </div>
  );
}
