import { useMemo, useState } from 'react';
import { useQuery } from '@powersync/react';
import { CalendarSheet } from '../components/CalendarSheet';
import { DaySummarySheet } from '../components/DaySummarySheet';
import { formatMoney, formatShort } from '../lib/money';
import { dayStart, formatDay, formatTime, periodStart, sameDay, toDbTime } from '../lib/dates';
import { PAYMENT_METHODS } from '../lib/payments';
import { useSession } from '../session/SessionContext';
import { ITEM_LABEL_SQL, qtyNice } from '../lib/units';

// The periods you can pick, and how many days back each one starts.
const PERIODS = [
  { id: 'today', label: 'Today', daysBack: 0, before: 'yesterday' },
  { id: 'week', label: '7 days', daysBack: 6, before: 'the 7 days before' },
  { id: 'month', label: '30 days', daysBack: 29, before: 'the 30 days before' },
  { id: 'day', label: '📅 Day', daysBack: 0, before: 'the day before' }, // a day picked on the calendar
];
// "No end": for Today, 7 days and 30 days the report runs up to now.
const NO_END = '9999-12-31';

type Summary = { count: number; sales: number; credit_given: number };
type MoneyRow = { paid_by: string; amount: number };
type ProfitRow = { profit: number; unknown_qty: number };
type TopRow = {
  product_id: string;
  name: string;
  emoji: string | null;
  unit: string | null;
  qty: number;
  amount: number;
};
type StaffRow = {
  staff_id: string | null;
  name: string | null;
  count: number;
  amount: number;
};
type RecentRow = {
  id: string;
  staff_name: string | null;
  items: string | null;
  total: number;
  paid_by: string;
  created_at: string;
  customer_name: string | null;
  book_change: number;
};

// How many products of a sale show before "+N more".
const SHOWN_ITEMS = 2;

// The products of one recent sale: "2× Bread, 1× Water" and, when there are
// more, a "+3 more" button that opens the whole list (one product per line).
function SaleItems({ items }: { items: string }) {
  const [open, setOpen] = useState(false);
  const parts = items.split(', ');
  if (parts.length <= SHOWN_ITEMS) return <span className="sale-items">{items}</span>;
  if (open) {
    return (
      <span className="sale-items-list">
        {parts.map((part, n) => (
          <span key={n}>{part}</span>
        ))}
        <button className="more-items" onClick={() => setOpen(false)}>
          Show less
        </button>
      </span>
    );
  }
  return (
    <span className="sale-items">
      {parts.slice(0, SHOWN_ITEMS).join(', ')}{' '}
      <button className="more-items" onClick={() => setOpen(true)}>
        +{parts.length - SHOWN_ITEMS} more
      </button>
    </span>
  );
}

// The Report tab. Everything is worked out from the sales saved on this
// phone, so it works offline. Each useQuery re-runs by itself after a sale.
export function ReportScreen() {
  const [periodId, setPeriodId] = useState('today');
  const [showSummary, setShowSummary] = useState(false);
  // The day picked on the calendar (midnight), and whether the calendar is open.
  const [pickedDay, setPickedDay] = useState(() => dayStart(new Date()));
  const [showCalendar, setShowCalendar] = useState(false);
  // Cashiers can see sales but not profit.
  const { isOwner } = useSession();
  const period = PERIODS.find((p) => p.id === periodId)!;
  const isDay = periodId === 'day';
  const isToday = sameDay(pickedDay, new Date());

  // useMemo: work out the times only when the period or day changes.
  // start/end: the period shown. prevStart: the same length of time just
  // before it, to compare with (today vs yesterday). It ends at start.
  const { start, end, prevStart } = useMemo(() => {
    if (isDay) {
      return {
        start: toDbTime(pickedDay),
        end: toDbTime(dayStart(pickedDay, 1)),
        prevStart: toDbTime(dayStart(pickedDay, -1)),
      };
    }
    return { start: periodStart(period.daysBack), end: NO_END, prevStart: periodStart(period.daysBack * 2 + 1) };
  }, [isDay, pickedDay, period.daysBack]);

  // Pick a day on the calendar (or with the ‹ › arrows).
  function pickDay(day: Date) {
    setPickedDay(dayStart(day));
    setPeriodId('day');
    setShowCalendar(false);
  }

  // 1. How many sales, how much they came to, and how much went on credit.
  const { data: summaryRows } = useQuery<Summary>(
    `SELECT COUNT(*) AS count,
            COALESCE(SUM(total), 0) AS sales,
            COALESCE(SUM(CASE WHEN book_change > 0 THEN book_change ELSE 0 END), 0) AS credit_given
     FROM sales WHERE datetime(created_at) >= ? AND datetime(created_at) < ?`,
    [start, end],
  );

  // 1b. Sales in the period before, for the "▲ UGX 12k more than yesterday" line.
  const { data: prevRows } = useQuery<{ sales: number }>(
    'SELECT COALESCE(SUM(total), 0) AS sales FROM sales WHERE datetime(created_at) >= ? AND datetime(created_at) < ?',
    [prevStart, start],
  );

  // 2. Money that actually came in, per payment method: what was kept from
  //    sales (total minus what went in the book) plus credit paid back.
  const { data: money } = useQuery<MoneyRow>(
    `SELECT paid_by, SUM(amount) AS amount FROM (
       SELECT paid_by, total - COALESCE(book_change, 0) AS amount FROM sales WHERE datetime(created_at) >= ? AND datetime(created_at) < ?
       UNION ALL
       SELECT paid_by, -amount AS amount FROM credit_entries
       WHERE sale_id IS NULL AND datetime(created_at) >= ? AND datetime(created_at) < ?
     ) GROUP BY paid_by`,
    [start, end, start, end],
  );

  // 3. Profit = (selling price - buying price) x how many, for each item sold.
  //    Items without a buying price are left out and counted separately.
  const { data: profitRows } = useQuery<ProfitRow>(
    `SELECT COALESCE(SUM(i.qty * (i.unit_price - i.unit_cost)), 0) AS profit,
            -- items without a buying price: pieces one by one, a kg line counts as 1
            COALESCE(SUM(CASE WHEN i.unit_cost IS NULL THEN (CASE WHEN p.unit = 'kg' THEN 1 ELSE i.qty END) ELSE 0 END), 0) AS unknown_qty
     FROM sale_items i JOIN sales s ON s.id = i.sale_id
     LEFT JOIN products p ON p.id = i.product_id
     WHERE datetime(s.created_at) >= ? AND datetime(s.created_at) < ?`,
    [start, end],
  );

  // 4. The five products that brought in the most money.
  const { data: top } = useQuery<TopRow>(
    `SELECT i.product_id, p.name, p.emoji, p.unit, SUM(i.qty) AS qty, SUM(i.qty * i.unit_price) AS amount
     FROM sale_items i
     JOIN sales s ON s.id = i.sale_id
     JOIN products p ON p.id = i.product_id
     WHERE datetime(s.created_at) >= ? AND datetime(s.created_at) < ?
     GROUP BY i.product_id
     ORDER BY amount DESC
     LIMIT 5`,
    [start, end],
  );

  // 5. Sales by staff: how much each person sold (empty name = unknown,
  //    for sales made before we saved who made them).
  const { data: byStaff } = useQuery<StaffRow>(
    `SELECT s.staff_id, st.name, COUNT(*) AS count, SUM(s.total) AS amount
     FROM sales s LEFT JOIN staff st ON st.id = s.staff_id
     WHERE datetime(s.created_at) >= ? AND datetime(s.created_at) < ?
     GROUP BY s.staff_id
     ORDER BY amount DESC`,
    [start, end],
  );

  // 6. The last ten sales (or all sales of a picked day), with the client's name (empty for walk-ins)
  //    and who made the sale.
  const { data: recent } = useQuery<RecentRow>(
    `SELECT s.id, s.total, s.paid_by, s.created_at, COALESCE(s.book_change, 0) AS book_change,
            c.name AS customer_name, st.name AS staff_name,
            (SELECT group_concat(${ITEM_LABEL_SQL}, ', ')
             FROM sale_items i JOIN products p ON p.id = i.product_id
             WHERE i.sale_id = s.id) AS items
     FROM sales s
     LEFT JOIN customers c ON c.id = s.customer_id
     LEFT JOIN staff st ON st.id = s.staff_id
     WHERE datetime(s.created_at) >= ? AND datetime(s.created_at) < ?
     ORDER BY datetime(s.created_at) DESC
     LIMIT ?`,
    [start, end, isDay ? 500 : 10], // a picked day shows all its sales, the others the last ten
  );

  const summary = summaryRows[0] ?? { count: 0, sales: 0, credit_given: 0 };
  const profit = profitRows[0] ?? { profit: 0, unknown_qty: 0 };
  const moneyIn = money.reduce((sum, m) => sum + m.amount, 0);
  const methodLabel = (id: string) => PAYMENT_METHODS.find((m) => m.id === id);

  // Bars by money, so kg products and pieces can be compared.
  const topMax = Math.max(1, ...top.map((t) => t.amount));
  const staffMax = Math.max(1, ...byStaff.map((s) => s.amount));
  // Up or down compared with the period before.
  const prevSales = prevRows[0]?.sales ?? 0;
  // In money, not percent: "▲ UGX 12k more than yesterday". Hidden when both are 0.
  const change = prevSales > 0 || summary.sales > 0 ? summary.sales - prevSales : null;

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>Report</h1>
        <p>
          {summary.count} sale{summary.count === 1 ? '' : 's'} ·{' '}
          {isDay ? (isToday ? 'today' : formatDay(pickedDay)) : period.label.toLowerCase()}
        </p>
        <div className="hero-seg four">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              className={p.id === periodId ? 'active' : ''}
              // 📅 Day opens the calendar; the others switch straight away.
              onClick={() => (p.id === 'day' ? setShowCalendar(true) : setPeriodId(p.id))}
            >
              {p.label}
            </button>
          ))}
        </div>
        {isDay && (
          <div className="day-bar">
            <button onClick={() => pickDay(dayStart(pickedDay, -1))} aria-label="Day before">
              ‹
            </button>
            <button className="day-name" onClick={() => setShowCalendar(true)}>
              📅{' '}
              {pickedDay.toLocaleDateString('en-GB', {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
            </button>
            <button onClick={() => pickDay(dayStart(pickedDay, 1))} disabled={isToday} aria-label="Day after">
              ›
            </button>
          </div>
        )}
      </header>

      <div className="report">
        <button className="primary-button summary-open" onClick={() => setShowSummary(true)}>
          📄{' '}
          {isDay && !isToday
            ? `Summary for ${pickedDay.getDate()} ${pickedDay.toLocaleDateString('en-GB', { month: 'short' })}`
            : "Today's summary"}
        </button>

        {/* Colours have one job each: near-black totals, green profit,
            amber for credit (money not in yet), red when going down. */}
        <div className="kpis">
          <div className="kpi">
            <small>Sales</small>
            <strong>{formatShort(summary.sales)}</strong>
            {change !== null && (
              <em className={change >= 0 ? 'c-pos' : 'c-neg'}>
                {change === 0
                  ? `Same as ${period.before}`
                  : `${change > 0 ? '▲' : '▼'} ${formatShort(Math.abs(change))} ${change > 0 ? 'more' : 'less'} than ${period.before}`}
              </em>
            )}
          </div>
          {isOwner && (
            <div className="kpi profit">
              <small>Profit</small>
              <strong className={profit.profit < 0 ? 'c-neg' : ''}>{formatShort(profit.profit)}</strong>
              <em className="c-pos">Money you made</em>
            </div>
          )}
          <div className="kpi">
            <small>Money in</small>
            <strong>{formatShort(moneyIn)}</strong>
            <em>Cash and phone money</em>
          </div>
          <div className="kpi credit">
            <small>Sold on credit</small>
            <strong>{formatShort(summary.credit_given)}</strong>
            <em className="c-amb">Not paid yet</em>
          </div>
        </div>
        {isOwner && profit.unknown_qty > 0 && (
          <p className="sheet-note">
            {profit.unknown_qty} item{profit.unknown_qty === 1 ? '' : 's'} sold had no buying price, so they are not in
            the profit. Add one on the Stock tab.
          </p>
        )}

        <div className="card">
          <h3 className="card-title">Money in by method</h3>
          {PAYMENT_METHODS.map((m) => {
            const amount = money.find((row) => row.paid_by === m.id)?.amount ?? 0;
            const share = moneyIn > 0 ? Math.round((amount / moneyIn) * 100) : 0;
            return (
              <div className="method-row" key={m.id}>
                <span>{m.label}</span>
                <div className="bar">
                  <div className={`bar-fill ${m.id}`} style={{ width: `${share}%` }} />
                </div>
                <strong>{formatShort(amount)}</strong>
              </div>
            );
          })}
        </div>

        {isOwner && (
          <div className="card">
            <h3 className="card-title">Sales by staff</h3>
            {byStaff.length === 0 && <p className="sheet-note">No sales yet.</p>}
            {byStaff.map((s) => (
              <div className="method-row" key={s.staff_id ?? 'unknown'}>
                <span>
                  {s.name ?? 'Unknown'}
                  <small className="row-sub">
                    {s.count} {s.count === 1 ? 'sale' : 'sales'}
                  </small>
                </span>
                <div className="bar">
                  <div className="bar-fill top" style={{ width: `${(s.amount / staffMax) * 100}%` }} />
                </div>
                <strong>{formatShort(s.amount)}</strong>
              </div>
            ))}
          </div>
        )}

        <div className="card">
          <h3 className="card-title">Top sellers</h3>
          {top.length === 0 && <p className="sheet-note">No sales yet.</p>}
          {top.map((t) => (
            <div className="method-row" key={t.product_id}>
              <span>
                {t.emoji} {t.name}
              </span>
              <div className="bar">
                <div className="bar-fill top" style={{ width: `${(t.amount / topMax) * 100}%` }} />
              </div>
              <strong>{qtyNice(t.qty, t.unit)} sold</strong>
            </div>
          ))}
        </div>

        <div className="card">
          <h3 className="card-title">{isDay ? 'Sales that day' : 'Recent sales'}</h3>
          {recent.length === 0 && <p className="sheet-note">No sales yet.</p>}
          {recent.map((r) => (
            <div className="history-row" key={r.id}>
              <span>
                <strong>{r.customer_name ?? 'Walk-in'}</strong>
                <small>
                  {formatTime(r.created_at)} · {methodLabel(r.paid_by)?.label}
                  {r.book_change > 0 ? ' · on credit' : ''}
                  {r.items && <SaleItems items={r.items} />}
                  {r.staff_name && <span className="by-staff">by {r.staff_name}</span>}
                </small>
              </span>
              <strong className={r.book_change > 0 ? 'c-amb' : ''}>{formatMoney(r.total)}</strong>
            </div>
          ))}
        </div>
      </div>
      {showSummary && (
        <DaySummarySheet day={isDay ? pickedDay : dayStart(new Date())} onClose={() => setShowSummary(false)} />
      )}
      {showCalendar && <CalendarSheet value={pickedDay} onPick={pickDay} onClose={() => setShowCalendar(false)} />}
    </div>
  );
}
