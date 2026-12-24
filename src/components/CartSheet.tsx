import { useState } from 'react';
import { InlinePic } from './ProductPic';
import { foodName } from '../lib/foodNames';
import type { CartLine } from '../cart/useCart';
import { MAX_MONEY, formatMoney } from '../lib/money';
import { isMeasured, isPlateMode, measureNice, moreThan, lineTotal, stockText, unitWord } from '../lib/units';
import { t } from '../i18n/i18n';

type Props = {
  lines: CartLine[];
  onHandOf?: (product: CartLine['product']) => number; // stock now (a restaurant has none)
  total: number;
  onAdd: (line: CartLine) => void;
  onRemoveOne: (line: CartLine) => void;
  onTapWeight: (line: CartLine) => void; // a kg line: type the weight
  onSetQty: (line: CartLine, qty: number) => void; // pieces: the number typed
  onRemoveLine: (line: CartLine) => void; // × takes the whole line out
  onFinish: () => void;
  onClose: () => void;
  finishLabel?: string; // words on the big button (default: Next: payment)
};

// The panel that slides up from the bottom and lists what is in the cart.
// For kg products − and + change by ¼ kg, and tapping the weight lets you type it.
// The number of pieces can be typed too: a carton of 48 is not 47 taps on +.
export function CartSheet({ lines, onHandOf, total, onAdd, onRemoveOne, onTapWeight, onSetQty, onRemoveLine, onFinish, onClose, finishLabel }: Props) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      {/* stopPropagation: a tap inside the sheet should not close it */}
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{t('Cart')}</h2>
          <button className="link-button" onClick={onClose}>{t('Close')}</button>
        </div>

        {lines.map((line) => {
          const kg = isMeasured(line.product);
          // A shop that never typed its stock (0 left) isn't told every time.
          const onHand = onHandOf?.(line.product) ?? 0;
          const tooMany = onHand > 0 && moreThan(line.qty, onHand);
          return (
            <div className="cart-line" key={line.product.id}>
              <button
                className="remove-line"
                onClick={() => onRemoveLine(line)}
                aria-label={t('Remove {name} from the cart', { name: foodName(line.product.name) })}
              >
                ×
              </button>
              <span className="cart-line-name">
                <InlinePic product={line.product} /> {foodName(line.product.name)}
                {/* The kg price under the name (a restaurant's plate price is on the Sell screen). */}
                {kg && !isPlateMode() && <small>{formatMoney(line.product.price ?? 0)} / {unitWord(1, line.product.unit)}</small>}
                {tooMany && <small className="c-amb">{t('That is more than the {qty} in stock.', { qty: stockText(onHand, line.product.unit) })}</small>}
              </span>
              <div className="qty-controls">
                <button onClick={() => onRemoveOne(line)} aria-label={kg ? t('A bit less') : t('Remove one')}>−</button>
                {kg ? (
                  <button className="qty-tap" onClick={() => onTapWeight(line)} aria-label={t('Type how much')}>
                    {/* A restaurant's line just says ½ or ¾ (of a plate): it fits beside the name. */}
                    {isPlateMode() ? measureNice(line.qty).replace(` ${unitWord(line.qty)}`, '') : measureNice(line.qty, line.product.unit)}
                  </button>
                ) : (
                  <QtyBox qty={line.qty} onSet={(qty) => onSetQty(line, qty)} />
                )}
                <button onClick={() => onAdd(line)} aria-label={kg ? t('A bit more') : t('Add one')}>+</button>
              </div>
              <span className="cart-line-total">
                {formatMoney(lineTotal(line.qty, line.product.price ?? 0))}
              </span>
            </div>
          );
        })}

        <div className="cart-total">
          <span>{t('Total')}</span>
          <strong>{formatMoney(total)}</strong>
        </div>
        {total > MAX_MONEY && <p className="form-warning">{t('This is too much for one sale. Check how many.')}</p>}
        <button className="primary-button" disabled={lines.length === 0 || total > MAX_MONEY} onClick={onFinish}>
          {finishLabel ?? t('Next: payment')}
        </button>
      </div>
    </div>
  );
}

// How many pieces: tap the number and type it.
function QtyBox({ qty, onSet }: { qty: number; onSet: (qty: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null); // null = not being typed
  return (
    <input
      className="qty-box"
      inputMode="numeric"
      aria-label={t('How many')}
      value={typed ?? String(qty)}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const text = e.target.value.replace(/\D/g, '').slice(0, 5);
        setTyped(text);
        // Empty or 0 while typing: the line stays as it was (× takes it out).
        if (Number(text) > 0) onSet(Number(text));
      }}
      onBlur={() => setTyped(null)}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}
