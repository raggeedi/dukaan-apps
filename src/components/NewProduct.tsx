import { useState } from 'react';
import { isMeatShop } from '../lib/meat';
import { ReadyRows, useReadyKinds } from '../meat/ReadyRows';
import { t } from '../i18n/i18n';
import { ProductForm, type ProductFormProps } from './ProductForm';

// "+ New product". A meat shop first sees the meat and milk it doesn't have
// yet: one tap, and only the price and stock are left to write. Other shops,
// and a barcode that was just scanned, go straight to the form.
export function NewProduct(props: Omit<ProductFormProps, 'product' | 'ready'>) {
  const { kinds, loading } = useReadyKinds();
  // '' = something that is not in the list.
  const [picked, setPicked] = useState<string | null>(isMeatShop() && !props.initialBarcode ? null : '');

  if (picked === null && loading) return null;
  if (picked !== null || kinds.length === 0) return <ProductForm {...props} ready={picked ?? ''} />;
  return (
    <div className="sheet-backdrop" onClick={props.onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{t('New product')}</h2>
          <button type="button" className="link-button" onClick={props.onClose}>
            {t('Cancel')}
          </button>
        </div>
        <ReadyRows kinds={kinds} onPick={setPicked} />
        <button type="button" className="photo-button" onClick={() => setPicked('')}>
          + {t('Something else')}
        </button>
      </div>
    </div>
  );
}
