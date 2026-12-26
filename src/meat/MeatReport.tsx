import { useMemo } from 'react';
import { dayStart, formatDay, parseDbTime, toDbTime } from '../lib/dates';
import { shownEmoji } from '../lib/emoji';
import { formatMoney, moneyNumber } from '../lib/money';
import { typeName } from '../costs/CostSheets';
import { t } from '../i18n/i18n';
import { useMeatProfit, type MeatProfit } from './useMeatProfit';

// The profit of a meat shop, for its owner (Report and the day's summary). An
// animal is paid for in one day and sold over several, so one day alone would
// show a big loss and then only gains: a single day shows the 7 days up to it.
// A day from before the shop wrote its costs keeps the profit it had.
export function useDayProfit(day: Date): { profit: MeatProfit; week: boolean } {
  const dayTime = day.getTime();
  const { weekStart, start, end } = useMemo(
    () => ({ weekStart: toDbTime(dayStart(new Date(dayTime), -6)), start: toDbTime(dayStart(new Date(dayTime))), end: toDbTime(dayStart(new Date(dayTime), 1)) }),
    [dayTime],
  );
  const week = useMeatProfit(weekStart, end);
  const alone = useMeatProfit(start, end);
  const isNew = week.started !== null && toDbTime(week.started) < end;
  return { profit: isNew ? week : alone, week: isNew };
}

const WRITE_COSTS = () => t('To see your profit, tap Add a cost and write what each animal or delivery cost you.');

// `day`: one day is shown (today, or picked on the calendar).
type Props = { start: string; end: string; day: Date | null; onSeeCosts: () => void };
export function MeatProfitCard({ start, end, day, onSeeCosts }: Props) {
  return day ? <DayCard day={day} /> : <PeriodCard start={start} end={end} onSeeCosts={onSeeCosts} />;
}

function DayCard({ day }: { day: Date }) {
  const { profit: p, week } = useDayProfit(day);
  if (p.loading) return null;
  const nothing = !week && p.old.known === 0;
  return (
    <div className="card meat-profit">
      <h3 className="card-title">{profitLabel(week)}</h3>
      {!nothing && <strong className={p.profit < 0 ? 'big c-neg' : 'big c-pos'}>{formatMoney(p.profit)}</strong>}
      <p className="hint">
        {week
          ? t('An animal is bought in one day and sold over several days. So one day alone does not show the profit.')
          : !p.started
            ? WRITE_COSTS()
            : t('Worked out from the buying prices you used before.')}
      </p>
    </div>
  );
}

function PeriodCard({ start, end, onSeeCosts }: { start: string; end: string; onSeeCosts: () => void }) {
  const p = useMeatProfit(start, end);
  if (p.loading) return null;
  // Days of the period from before the costs were written.
  const before = p.old.known > 0;
  if (!p.started && !before) {
    return (
      <div className="card meat-profit">
        <h3 className="card-title">{t('Profit')}</h3>
        <p className="hint">{WRITE_COSTS()}</p>
      </div>
    );
  }
  return (
    <div className="card profit-math">
      <h3 className="card-title">{t('Profit')}</h3>
      {before && (
        <div className="math-line">
          <span>
            {p.started ? t('Profit before {day}', { day: formatDay(parseDbTime(p.old.until)) }) : t('Profit so far')}
            <small>{t('Worked out from the buying prices you used before.')}</small>
          </span>
          <strong className={p.old.profit < 0 ? 'c-neg' : 'c-pos'}>{moneyNumber(Math.round(p.old.profit))}</strong>
        </div>
      )}
      {p.started && (
        <>
          <div className="math-line">
            <span>{before ? t('Sales since then') : t('Sales')}</span>
            <strong className="c-pos">{moneyNumber(p.sales)}</strong>
          </div>
          {p.spent.map((s) => (
            <div className="math-line" key={s.name}>
              <span>
                {shownEmoji(s.line.costType?.emoji ?? '📦')} {typeName(s.line.costType)}
              </span>
              <strong className="c-neg">− {moneyNumber(s.amount)}</strong>
            </div>
          ))}
          {p.share > 0 && (
            <div className="math-line">
              <span>{t('Monthly costs, share')}</span>
              <strong className="c-neg">− {moneyNumber(p.share)}</strong>
            </div>
          )}
        </>
      )}
      <div className="math-line total">
        <span>{t('Profit')}</span>
        <strong className={p.profit < 0 ? 'c-neg' : 'c-pos'}>{formatMoney(p.profit)}</strong>
      </div>
      {!p.started && <p className="hint">{WRITE_COSTS()}</p>}
      <button className="link-button see-all" onClick={onSeeCosts}>
        {t('See all costs')} ›
      </button>
    </div>
  );
}

// "Profit, last 7 days" on the day's summary, and in its WhatsApp text.
export const profitLabel = (week: boolean) => (week ? t('Profit, 7 days up to this day') : t('Profit'));
