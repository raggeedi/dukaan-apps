import { useMemo, useState } from 'react';
import { useQuery } from '@powersync/react';
import { createdSince, dayStart, monthYear, parseDbTime, sameDay, toDbTime } from '../lib/dates';
import { getLang, t } from '../i18n/i18n';

// Monday first.
const WEEKDAYS = { en: ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'], so: ['Is', 'Ta', 'Ar', 'Kh', 'Ji', 'Sa', 'Ax'] };

// A month calendar to pick a day for the Report. Days with sales get a
// green dot. Days after today can't be picked.
export function CalendarSheet({
  value,
  onPick,
  onClose,
}: {
  value: Date;
  onPick: (day: Date) => void;
  onClose: () => void;
}) {
  // The month on screen: its first day.
  const [month, setMonth] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  const today = dayStart(new Date());
  const nextMonth = new Date(month.getFullYear(), month.getMonth() + 1, 1);
  const prevMonth = new Date(month.getFullYear(), month.getMonth() - 1, 1);
  const isThisMonth = month.getFullYear() === today.getFullYear() && month.getMonth() === today.getMonth();

  // The times of every sale in this month, to know which days get a dot.
  const { data: sales } = useQuery<{ created_at: string }>(
    `SELECT created_at FROM sales WHERE ${createdSince(toDbTime(month))} AND datetime(created_at) >= ? AND datetime(created_at) < ?`,
    [toDbTime(month), toDbTime(nextMonth)],
  );
  // The day numbers (1 to 31) that had at least one sale.
  const daysWithSales = useMemo(() => {
    const days = new Set<number>();
    for (const s of sales) {
      const d = parseDbTime(s.created_at);
      if (d.getMonth() === month.getMonth()) days.add(d.getDate());
    }
    return days;
  }, [sales, month]);

  // Empty boxes before day 1, so it lands under the right weekday (Monday first).
  const blanks = (month.getDay() + 6) % 7;
  const daysInMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const title = monthYear(month);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet calendar" onClick={(e) => e.stopPropagation()}>
        <div className="cal-head">
          <button onClick={() => setMonth(prevMonth)} aria-label={t('Month before')}>
            ‹
          </button>
          <strong>{title}</strong>
          <button onClick={() => setMonth(nextMonth)} disabled={isThisMonth} aria-label={t('Month after')}>
            ›
          </button>
        </div>
        <div className="cal-grid">
          {WEEKDAYS[getLang()].map((w) => (
            <small key={w}>{w}</small>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <span key={`b${i}`} />
          ))}
          {Array.from({ length: daysInMonth }, (_, i) => {
            const day = new Date(month.getFullYear(), month.getMonth(), i + 1);
            const classes = [
              daysWithSales.has(i + 1) ? 'has-sales' : '',
              sameDay(day, today) ? 'is-today' : '',
              sameDay(day, value) ? 'picked' : '',
            ];
            return (
              <button key={i} className={classes.join(' ')} disabled={day > today} onClick={() => onPick(day)}>
                {i + 1}
              </button>
            );
          })}
        </div>
        <p className="sheet-note">
          <span className="cal-dot" /> {t('green dot = there were sales that day. Tap a day to see it.')}
        </p>
      </div>
    </div>
  );
}
