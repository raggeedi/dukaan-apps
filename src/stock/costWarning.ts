import { isMeasuredUnit, unitWord } from '../lib/units';
import { t } from '../i18n/i18n';

// The price of a whole carton (or sack) typed as the price of one: every sale
// of it would show a big loss. '' when the buying price is not above the price.
export function costTooHigh(cost: number, price: number, unit: string | null | undefined): string {
  if (!(price > 0 && cost > price)) return '';
  return isMeasuredUnit(unit)
    ? t('You pay more for it than you sell it for. Type what 1 {unit} costs you, not a whole sack or roll.', { unit: unitWord(1, unit) })
    : t('You pay more for it than you sell it for. Type what one costs you, not a whole carton.');
}
