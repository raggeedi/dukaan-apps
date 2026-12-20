import { shownEmoji } from '../lib/emoji';
import { foodName } from '../lib/foodNames';
import type { CartLine } from '../cart/useCart';
import { formatMoney } from '../lib/money';
import { isMeasured, isPlateMode, measureNice, lineTotal, unitWord } from '../lib/units';
import { t } from '../i18n/i18n';

type Props = {
  lines: CartLine[];
  total: number;
  onAdd: (line: CartLine) => void;
  onRemoveOne: (line: CartLine) => void;
  onTapWeight: (line: CartLine) => void; // a kg line: type the weight
  onRemoveLine: (line: CartLine) => void; // × takes the whole line out
  onFinish: () => void;
  onClose: () => void;
  finishLabel?: string; // words on the big button (default: Next: payment)
};

// The panel that slides up from the bottom and lists what is in the cart.
// For kg products − and + change by ¼ kg, and tapping the weight lets you type it.
export function CartSheet({ lines, total, onAdd, onRemoveOne, onTapWeight, onRemoveLine, onFinish, onClose, finishLabel }: Props) {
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
                {line.product.photo ? <img className="inline-photo" src={line.product.photo} alt="" /> : shownEmoji(line.product.emoji)} {foodName(line.product.name)}
                {/* The kg price under the name (a restaurant's plate price is on the Sell screen). */}
                {kg && !isPlateMode() && <small>{formatMoney(line.product.price ?? 0)} / {unitWord(1, line.product.unit)}</small>}
              </span>
              <div className="qty-controls">
                <button onClick={() => onRemoveOne(line)} aria-label={kg ? t('A bit less') : t('Remove one')}>−</button>
                {kg ? (
                  <button className="qty-tap" onClick={() => onTapWeight(line)} aria-label={t('Type how much')}>
                    {/* A restaurant's line just says ½ or ¾ (of a plate): it fits beside the name. */}
                    {isPlateMode() ? measureNice(line.qty).replace(` ${unitWord(line.qty)}`, '') : measureNice(line.qty, line.product.unit)}
                  </button>
                ) : (
                  <span>{line.qty}</span>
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
        <button className="primary-button" disabled={lines.length === 0} onClick={onFinish}>
          {finishLabel ?? t('Next: payment')}
        </button>
      </div>
    </div>
  );
}
