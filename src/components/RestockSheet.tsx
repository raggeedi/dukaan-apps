import { useState } from 'react';
import type { ProductWithStock } from '../screens/StockScreen';
import { costTooHigh } from '../stock/costWarning';
import { addStockMove, setCostPrice, setCountedStock } from '../stock/stockActions';
import { useSession } from '../session/SessionContext';
import { MAX_QTY, SACKS, isMeasured, measureText, roundQty, unitWord } from '../lib/units';
import { formatMoney, fromMinor, moneyInputMode, toMinor, typedMoney } from '../lib/money';
import { ProductPic } from './ProductPic';
import { t, type Text } from '../i18n/i18n';
import { useBusy } from '../lib/useBusy';
import { isMeatShop } from '../lib/meat';
import { foodName } from '../lib/foodNames';

type Props = { product: ProductWithStock; onClose: () => void; onEdit?: () => void };

// How a delivery of a kg product comes in: in sacks (kiish 50 kg, ½ kiish 25 kg) or loose kg.
type DeliveryKind = 'kiish' | 'half' | 'kg';

// The panel that opens when you tap a product on the Stock screen.
// Jobs: add a delivery, fix the number after counting (or weighing) what is
// left, and set the buying price. The ✏️ Edit button opens the whole product.
// A kg product can arrive in sacks: pick 1 kiish or ½ kiish, then how many.
export function RestockSheet({ product, onClose, onEdit }: Props) {
  const measured = isMeasured(product);
  const isKgProduct = product.unit === 'kg';
  const bySack = isKgProduct && !isMeatShop(); // chicken and fish are weighed, they don't come in sacks
  const { isOwner, workerPhone } = useSession(); // only the owner sees buying prices and edits
  const [kind, setKind] = useState<DeliveryKind>(bySack ? 'kiish' : 'kg');
  const sack = SACKS.find((s) => s.id === kind);
  // Kept as text so a weight like "12.5" can be typed.
  const [arrived, setArrived] = useState('1');
  const [counted, setCounted] = useState('');
  // The buying price box: for 1 sack when sacks are picked, else for 1 kg / piece.
  const [cost, setCost] = useState(product.cost_price != null ? fromMinor(product.cost_price) : '');
  const [sackCost, setSackCost] = useState(product.cost_price != null ? fromMinor(product.cost_price * 50) : '');

  // Pieces and sacks are whole numbers; kg, metres and yards can be fractions.
  const wholeOnly = !measured || !!sack;
  const toQty = (text: string) => (wholeOnly ? Math.round(Number(text) || 0) : roundQty(Number(text) || 0));
  const arrivedCount = Math.min(Math.max(0, toQty(arrived)), Math.floor(MAX_QTY / (sack?.kg ?? 1)));
  // What really goes into stock: 3 kiish = 150 kg.
  const arrivedQty = sack ? arrivedCount * sack.kg : arrivedCount;
  const show = (qty: number) => (measured ? measureText(qty, product.unit) : String(qty));

  // A buying price was typed here and is not saved yet.
  const [costTyped, setCostTyped] = useState(false);
  const [costSaved, setCostSaved] = useState(false);

  function pickKind(next: DeliveryKind) {
    setKind(next);
    setArrived(next === 'kg' ? '50' : '1');
    // The price follows the sack: ½ kiish costs half of a kiish, also when it
    // was only typed and not saved yet.
    const typed = sack ? sackCost : cost;
    const oneKg = !costTyped ? product.cost_price : typed === '' ? null : toMinor(typed) / (sack?.kg ?? 1);
    if (oneKg == null) return;
    const kg = SACKS.find((s) => s.id === next)?.kg;
    if (kg) setSackCost(fromMinor(Math.round(oneKg * kg)));
    else setCost(fromMinor(Math.round(oneKg)));
  }

  // One save at a time: a double tap must not add the delivery twice.
  const saving = useBusy();

  const addDelivery = () =>
    saving.run(async () => {
      await saveTypedCost();
      await addStockMove(product.id, arrivedQty, 'restock');
      onClose();
    });

  // What was typed as the real count, or null when it isn't a number (0 or more) or far too big.
  const countedQty = counted.trim() !== '' && Number(counted) >= 0 && Number(counted) <= MAX_QTY ? Number(counted) : null;
  const fixCount = () =>
    saving.run(async () => {
      if (countedQty === null) return;
      // We never overwrite the old number. We add the difference instead:
      // app says 10, shelf has 8, so we add a row of -2.
      await saveTypedCost();
      await setCountedStock(product.id, roundQty(countedQty), !measured);
      onClose();
    });

  // The price is always saved for 1 kg (or 1 piece). A sack price is shared out:
  // $28 for a 50 kg kiish = $0.56 a kg.
  const costPerUnit = Math.max(0, sack ? Math.round(toMinor(sackCost) / sack.kg) : toMinor(cost));
  const costWarning = costTooHigh(costPerUnit, product.price ?? 0, product.unit);
  const saveCost = () =>
    saving.run(async () => {
      await setCostPrice(product.id, costPerUnit);
      setCostTyped(false);
      // Stays open: the sacks that came may be typed above and not added yet.
      setCostSaved(true);
    });
  // The other buttons close the panel: a price typed here is saved with them.
  async function saveTypedCost() {
    if (costTyped && (sack ? sackCost : cost) !== '') await setCostPrice(product.id, costPerUnit);
  }

  const askCount: Text = product.unit === 'kg' ? 'Weighed what is left?' : measured ? 'Measured what is left?' : 'Counted the shelf?';
  const countHint: Text =
    product.unit === 'kg' ? 'Weight in kg' : product.unit === 'metre' ? 'Metres left' : product.unit === 'yard' ? 'Yards left' : product.unit === 'litre' ? 'Litres left' : 'Real count';

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2 className="with-pic">
            <ProductPic product={product} className="product-emoji tiny" /> {foodName(product.name)}
          </h2>
          <div className="header-actions">
            {isOwner && onEdit && (
              <button className="edit-pill" onClick={onEdit}>
                ✏️ {t('Edit')}
              </button>
            )}
            <button className="link-button" onClick={onClose}>
              {t('Close')}
            </button>
          </div>
        </div>
        <p className="sheet-note">
          {t('In stock now:')} <strong>{show(product.on_hand)}</strong>
        </p>

        <h3>{isKgProduct ? t('New delivery comes in') : t('New delivery')}</h3>
        {bySack && (
          <div className="pick3">
            {SACKS.map((s) => (
              <button key={s.id} className={kind === s.id ? 'active' : ''} onClick={() => pickKind(s.id)}>
                <b>{s.label}</b>
                <small>{s.kg} kg</small>
              </button>
            ))}
            <button className={kind === 'kg' ? 'active' : ''} onClick={() => pickKind('kg')}>
              <b>Kg</b>
              <small>{t('type kg')}</small>
            </button>
          </div>
        )}
        {sack && <h3>{t('How many sacks?')}</h3>}
        <div className="stepper">
          <button onClick={() => setArrived(String(Math.max(wholeOnly ? 1 : 0, arrivedCount - 1)))} aria-label={t('One less')}>
            −
          </button>
          <input
            type="number"
            inputMode={wholeOnly ? 'numeric' : 'decimal'}
            step="any"
            min={0}
            value={arrived}
            onChange={(e) => setArrived(e.target.value)}
          />
          {(sack || measured) && <span className="unit-tag">{sack ? 'kiish' : unitWord(arrivedCount, product.unit)}</span>}
          <button onClick={() => setArrived(String(arrivedCount + 1))} aria-label={t('One more')}>
            +
          </button>
        </div>
        {sack && (
          <p className="calc-line">
            {arrivedCount} × {sack.kg} kg = <b>{measureText(arrivedQty)}</b>
          </p>
        )}
        <button className="primary-button" disabled={arrivedQty <= 0 || saving.busy} onClick={addDelivery}>
          {sack
            ? t('Add {sacks} kiish ({qty}) to stock', { sacks: arrivedCount, qty: measureText(arrivedQty) })
            : t('Add {qty} to stock', { qty: show(arrivedQty) })}
        </button>

        <h3>{t(askCount)}</h3>
        <div className="count-row">
          <input
            type="number"
            inputMode={measured ? 'decimal' : 'numeric'}
            step="any"
            placeholder={t(countHint)}
            value={counted}
            onChange={(e) => setCounted(e.target.value)}
          />
          <button className="secondary-button" disabled={countedQty === null || saving.busy} onClick={fixCount}>
            {product.unit === 'kg' ? t('Set weight') : t('Set count')}
          </button>
        </div>
        <p className="hint">
          {product.unit === 'kg'
            ? t('Put what is left on the scale and type the kg. The app fixes the stock (spills and extra given are not sales).')
            : t('Type what is really there. The app fixes the stock.')}
        </p>

        {isOwner && (
          <>
            <h3>{sack ? t('What you pay for {sack}', { sack: sack.label }) : t('Buying price (for profit)')}</h3>
            <div className="count-row">
              <input
                type="number"
                inputMode={moneyInputMode()}
                step="any"
                placeholder={measured ? t('What you pay for 1 {unit}', { unit: unitWord(1, product.unit) }) : t('What you pay for one')}
                value={sack ? sackCost : cost}
                onChange={(e) => {
                  setCostTyped(true);
                  setCostSaved(false);
                  if (sack) setSackCost(typedMoney(e.target.value));
                  else setCost(typedMoney(e.target.value));
                }}
              />
              <button className="secondary-button" disabled={(sack ? sackCost : cost) === '' || saving.busy} onClick={saveCost}>
                {costSaved ? t('Saved ✓') : t('Save')}
              </button>
            </div>
            {sack && sackCost !== '' && (
              <p className="hint">{t('= {money} for 1 kg (for profit)', { money: formatMoney(costPerUnit) })}</p>
            )}
            {costWarning && <p className="form-warning">{costWarning}</p>}
          </>
        )}
        {/* An owner on a phone left on a worker looked for Edit here, and nothing said why it was gone. */}
        {!isOwner && (
          <p className="sheet-note">
            🔒 {t('Only the owner can change the name and the price.')}
            {!workerPhone && ` ${t('Are you the owner? Tap More, then Switch user.')}`}
          </p>
        )}
      </div>
    </div>
  );
}
