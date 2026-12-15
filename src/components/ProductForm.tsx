import { useState } from 'react';
import { CATEGORIES } from '../lib/categories';
import { createProduct } from '../stock/stockActions';
import { useSession } from '../session/SessionContext';
import { BarcodeScanner } from './BarcodeScanner';
import { db } from '../db/database';

type Props = {
  onClose: () => void;
  initialBarcode?: string; // filled in when you scanned a code that no product has yet
};

// The "New product" form on the Stock screen.
export function ProductForm({ onClose, initialBarcode = '' }: Props) {
  // Each box on the form has its own piece of state.
  const [name, setName] = useState('');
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
    setBarcodeNote(same ? `Careful: ${same.name} already has this barcode.` : '');
  }

  // The Save button only works once the two required boxes are filled.
  const canSave = name.trim() !== '' && Number(price) > 0;

  async function save(e: React.FormEvent) {
    e.preventDefault(); // Stop the browser reloading the page on submit.
    if (!canSave) return;
    await createProduct({
      name: name.trim(),
      price: Math.round(Number(price)),
      costPrice: costPrice === '' ? null : Math.round(Number(costPrice)),
      category,
      emoji: emoji.trim(),
      barcode: barcode.trim(),
      startingStock: Math.round(Number(startingStock) || 0),
      lowStockAt: Math.round(Number(lowStockAt) || 0),
    });
    onClose();
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet form" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="sheet-header">
          <h2>New product</h2>
          <button type="button" className="link-button" onClick={onClose}>
            Cancel
          </button>
        </div>

        <label>
          Name *
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Rice 1kg" autoFocus />
        </label>
        <div className="form-row">
          <label>
            Selling price *
            <input type="number" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} />
          </label>
          {isOwner && (
            <label>
              Buying price
              <input
                type="number"
                inputMode="numeric"
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                placeholder="for profit"
              />
            </label>
          )}
        </div>
        <div className="form-row">
          <label>
            Category
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              {CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="form-row">
          <label>
            Emoji
            <input value={emoji} onChange={(e) => setEmoji(e.target.value)} placeholder="📦" maxLength={4} />
          </label>
          <label>
            Barcode
            <div className="input-with-button">
              <input value={barcode} onChange={(e) => setBarcode(e.target.value)} placeholder="optional" />
              <button type="button" className="scan-button" onClick={() => setScanning(true)} aria-label="Scan barcode">
                📷
              </button>
            </div>
          </label>
        </div>
        {barcodeNote && <p className="form-warning">{barcodeNote}</p>}
        <div className="form-row">
          <label>
            Starting stock
            <input
              type="number"
              inputMode="numeric"
              value={startingStock}
              onChange={(e) => setStartingStock(e.target.value)}
            />
          </label>
          <label>
            Warn when at or below
            <input
              type="number"
              inputMode="numeric"
              value={lowStockAt}
              onChange={(e) => setLowStockAt(e.target.value)}
            />
          </label>
        </div>

        <button className="primary-button" type="submit" disabled={!canSave}>
          Save product
        </button>
      </form>
      {scanning && <BarcodeScanner onFound={gotBarcode} onClose={() => setScanning(false)} />}
    </div>
  );
}
