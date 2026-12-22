import { formatMoney, moneyNumber } from '../lib/money';
import { useSession } from '../session/SessionContext';
import { t, tn } from '../i18n/i18n';
import { OrdersReport } from './PayLater';
import { sumOf, useCosts } from '../costs/useCosts';
import { daysInMonth } from '../costs/costTypes';
import { parseDbTime } from '../lib/dates';

type Props = { start: string; end: string; onSeeCosts: () => void };

// Extra cards on the Report for a restaurant, owner only (waiters and
// cashiers don't see costs or profit): the real profit after costs, and
// what was not paid or was taken off.
export function RestaurantReport({ start, end, onSeeCosts }: Props) {
  const { isOwner } = useSession();
  const c = useCosts(start, end);
  if (!isOwner) return null;
  // "2,280,000 this month ÷ 31 days" for one day; "7 days of your monthly costs" for more.
  const monthTotal = sumOf(c.monthlyPaid);
  const shareNote =
    c.days === 1
      ? t('{money} this month ÷ {n} days', { money: moneyNumber(monthTotal), n: daysInMonth(parseDbTime(start)) })
      : tn(c.days, '{n} day of your monthly costs', '{n} days of your monthly costs');

  return (
    <>
      <div className="card profit-math">
        <h3 className="card-title">{t('Profit after costs')}</h3>
        <div className="math-line">
          <span>{t('Sales')}</span>
          <strong className="c-pos">{formatMoney(c.sales)}</strong>
        </div>
        <div className="math-line">
          <span>
            {t('Daily costs')}
            <small>
              {t('Cash')} {moneyNumber(c.dailyCash)} · {t('Mobile money')} {moneyNumber(c.dailyMobile)}
            </small>
          </span>
          <strong className="c-neg">− {moneyNumber(c.dailyTotal)}</strong>
        </div>
        <div className="math-line">
          <span>
            {c.days === 1 ? t('Monthly costs, this day’s share') : t('Monthly costs, share')}
            <small>{monthTotal > 0 || c.share > 0 ? shareNote : t('None written down for this month yet')}</small>
          </span>
          <strong className="c-neg">− {moneyNumber(c.share)}</strong>
        </div>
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
