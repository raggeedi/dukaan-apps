import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Product } from '../db/schema';
import { foodName, foodNameSql } from '../lib/foodNames';
import { saveProductChanges } from '../stock/stockActions';
import { useBusy } from '../lib/useBusy';
import { t } from '../i18n/i18n';
import { Money } from './MoneySign';
import { ProductPic } from './ProductPic';

type Props = { barcode: string; onLinked: (name: string) => void; onClose: () => void };

// A code was scanned that no product has, but the product is already in the
// shop's list, added without its barcode. Tapping it saves the code on it.
export function LinkBarcodeSheet({ barcode, onLinked, onClose }: Props) {
  const [search, setSearch] = useState('');
  const saving = useBusy();
  const { data: products, isLoading } = useQuery<Product>(
    `SELECT * FROM products p
     WHERE archived_at IS NULL AND COALESCE(barcode, '') = ''
       AND (p.name LIKE ? OR ${foodNameSql('p.name')} LIKE ?)
     ORDER BY p.name`,
    [`%${search.trim()}%`, `%${search.trim()}%`],
  );

  async function link(p: Product) {
    await saveProductChanges(p, { barcode });
    onLinked(foodName(p.name));
  }

  return (
    <div className="sheet-backdrop top" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{t('Which product is it?')}</h2>
          <button type="button" className="link-button" onClick={onClose}>
            {t('Close')}
          </button>
        </div>
        <p className="sheet-note">{t('Tap it to save barcode {code} on it. Only products with no barcode are here.', { code: barcode })}</p>
        <input
          className="pic-search"
          type="search"
          placeholder={t('Product name')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          // This list is inside the product form: Enter must not save it.
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault();
          }}
        />
        {!isLoading && products.length === 0 && <p className="sheet-note">{t('No products found.')}</p>}
        {products.map((p) => (
          <button type="button" key={p.id} className="link-row" disabled={saving.busy} onClick={() => saving.run(() => link(p))}>
            <ProductPic product={p} className="product-emoji small" />
            <b>{foodName(p.name)}</b>
            <Money amount={p.price ?? 0} size={14} />
          </button>
        ))}
      </div>
    </div>
  );
}
