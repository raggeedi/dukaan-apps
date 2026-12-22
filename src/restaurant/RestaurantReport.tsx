import { formatMoney, moneyNumber } from '../lib/money';
import { useSession } from '../session/SessionContext';
import { t } from '../i18n/i18n';
import { OrdersReport } from './PayLater';
import { useCosts } from '../costs/useCosts';
import { typeName } from '../costs/CostSheets';

type Props = { start: string; end: string; onSeeCosts: () => void };

// Extra cards on the Report for a restaurant, owner only (waiters and
// cashiers don't see costs or profit): the real profit after costs, and
// what was not paid or was taken off.
export function RestaurantReport({ start, end, onSeeCosts }: Props) {
  const { isOwner } = useSession();
  const c = useCosts(start, end);
  if (!isOwner) return null;
  // Costs taken off profit, by type: "Gas / charcoal 30,000 · Other 5,000".
  const counted = c.byType.filter((x) => !x.type.food && !(x.type.monthly && (x.type.price ?? 0) > 0 && !x.type.hidden));

  return (
    <>
      <div className="card profit-math">
        <h3 className="card-title">{t('Profit after costs')}</h3>
        <div className="math-line">
          <span>{t('Sales')}</span>
          <strong className="c-pos">{formatMoney(c.sales)}</strong>
        </div>
        <div className="math-line">
          <span>{t('Food cost (from your menu)')}</span>
          <strong className="c-neg">− {moneyNumber(c.food)}</strong>
        </div>
        {c.foodBought > 0 && (
          <div className="math-line soft">
            <span>
              {t('Market shopping: {money}', { money: moneyNumber(c.foodBought) })}
              <small>{t('already in the food cost, not taken off twice')}</small>
            </span>
          </div>
        )}
        {c.lost > 0 && (
          <div className="math-line">
            <span>{t('Food cooked but not paid for')}</span>
            <strong className="c-neg">− {moneyNumber(c.lost)}</strong>
          </div>
        )}
        <div className="math-line">
          <span>
            {t('Costs written down')}
            {counted.length > 0 && <small>{counted.map((x) => `${typeName(x.type)} ${moneyNumber(x.amount)}`).join(' · ')}</small>}
          </span>
          <strong className="c-neg">− {moneyNumber(c.counted)}</strong>
        </div>
        {c.share > 0 && (
          <div className="math-line">
            <span>
              {t('Share of monthly costs')}
              <small>{t('rent, staff pay ... ÷ 30 days × {n}', { n: c.days })}</small>
            </span>
            <strong className="c-neg">− {moneyNumber(c.share)}</strong>
          </div>
        )}
        <div className="math-line total">
          <span>{t('Profit')}</span>
          <strong className={c.profit < 0 ? 'c-neg' : 'c-pos'}>{formatMoney(c.profit)}</strong>
        </div>
        <button className="link-button see-all" onClick={onSeeCosts}>
          {t('See all costs')} ›
        </button>
      </div>

      <OrdersReport start={start} end={end} />
    </>
  );
}
