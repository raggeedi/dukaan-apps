import { useMemo, useState } from 'react';
import { useQuery } from '@powersync/react';
import { formatMoney } from '../lib/money';
import { formatTime, periodStart } from '../lib/dates';
import { PAYMENT_METHODS } from '../lib/payments';
import { useSession } from '../session/SessionContext';

// The periods you can pick, and how many days back each one starts.
const PERIODS = [
  { id: 'today', label: 'Today', daysBack: 0 },
  { id: 'week', label: '7 days', daysBack: 6 },
  { id: 'month', label: '30 days', daysBack: 29 },
];

type Summary = { count: number; sales: number; credit_given: number };
type MoneyRow = { paid_by: string; amount: number };
type ProfitRow = { profit: number; unknown_qty: number };
type TopRow = { product_id: string; name: string; emoji: string | null; qty: number; amount: number };
type RecentRow = { id: string; total: number; paid_by: string; created_at: string; customer_name: string | null };

// The Report tab. Everything is worked out from the sales saved on this
// phone, so it works offline. Each useQuery re-runs by itself after a sale.
export function ReportScreen() {
  const [periodId, setPeriodId] = useState('today');
  // Cashiers can see sales but not profit.
  const { isOwner } = useSession();
  const period = PERIODS.find((p) => p.id === periodId)!;
  // useMemo: work out the start time only when the period changes.
  const start = useMemo(() => periodStart(period.daysBack), [period.daysBack]);

  // 1. How many sales, how much they came to, and how much went on credit.
  const { data: summaryRows } = useQuery<Summary>(
    `SELECT COUNT(*) AS count,
            COALESCE(SUM(total), 0) AS sales,
            COALESCE(SUM(CASE WHEN book_change > 0 THEN book_change ELSE 0 END), 0) AS credit_given
     FROM sales WHERE created_at >= ?`,
    [start],
  );

  // 2. Money that actually came in, per payment method: what was kept from
  //    sales (total minus what went in the book) plus credit paid back.
  const { data: money } = useQuery<MoneyRow>(
    `SELECT paid_by, SUM(amount) AS amount FROM (
       SELECT paid_by, total - COALESCE(book_change, 0) AS amount FROM sales WHERE created_at >= ?
       UNION ALL
       SELECT paid_by, -amount AS amount FROM credit_entries WHERE sale_id IS NULL AND created_at >= ?
     ) GROUP BY paid_by`,
    [start, start],
  );

  // 3. Profit = (selling price - buying price) x how many, for each item sold.
  //    Items without a buying price are left out and counted separately.
  const { data: profitRows } = useQuery<ProfitRow>(
    `SELECT COALESCE(SUM(i.qty * (i.unit_price - i.unit_cost)), 0) AS profit,
            COALESCE(SUM(CASE WHEN i.unit_cost IS NULL THEN i.qty ELSE 0 END), 0) AS unknown_qty
     FROM sale_items i JOIN sales s ON s.id = i.sale_id
     WHERE s.created_at >= ?`,
    [start],
  );

  // 4. The five products that brought in the most money.
  const { data: top } = useQuery<TopRow>(
    `SELECT i.product_id, p.name, p.emoji, SUM(i.qty) AS qty, SUM(i.qty * i.unit_price) AS amount
     FROM sale_items i
     JOIN sales s ON s.id = i.sale_id
     JOIN products p ON p.id = i.product_id
     WHERE s.created_at >= ?
     GROUP BY i.product_id
     ORDER BY amount DESC
     LIMIT 5`,
    [start],
  );

  // 5. The last ten sales, with the client's name (empty for walk-ins).
  const { data: recent } = useQuery<RecentRow>(
    `SELECT s.id, s.total, s.paid_by, s.created_at, c.name AS customer_name
     FROM sales s LEFT JOIN customers c ON c.id = s.customer_id
     WHERE s.created_at >= ?
     ORDER BY s.created_at DESC
     LIMIT 10`,
    [start],
  );

  const summary = summaryRows[0] ?? { count: 0, sales: 0, credit_given: 0 };
  const profit = profitRows[0] ?? { profit: 0, unknown_qty: 0 };
  const moneyIn = money.reduce((sum, m) => sum + m.amount, 0);
  const methodLabel = (id: string) => PAYMENT_METHODS.find((m) => m.id === id);

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>Report</h1>
        <p>
          {summary.count} sale{summary.count === 1 ? '' : 's'} · {period.label.toLowerCase()}
        </p>
        <div className="chips">
          {PERIODS.map((p) => (
            <button key={p.id} className={p.id === periodId ? 'chip active' : 'chip'} onClick={() => setPeriodId(p.id)}>
              {p.label}
            </button>
          ))}
        </div>
      </header>

      <div className="report">
        <div className="tiles">
          <div className="tile">
            <span>Sales</span>
            <strong>{formatMoney(summary.sales)}</strong>
          </div>
          {isOwner && (
            <div className="tile profit">
              <span>Profit</span>
              <strong>{formatMoney(profit.profit)}</strong>
            </div>
          )}
          <div className="tile">
            <span>Money in</span>
            <strong>{formatMoney(moneyIn)}</strong>
          </div>
          <div className="tile credit">
            <span>Sold on credit</span>
            <strong>{formatMoney(summary.credit_given)}</strong>
          </div>
        </div>
        {isOwner && profit.unknown_qty > 0 && (
          <p className="sheet-note">
            {profit.unknown_qty} item{profit.unknown_qty === 1 ? '' : 's'} sold had no buying price, so they are not
            in the profit. Add one on the Stock tab.
          </p>
        )}

        <h3>Money in by method</h3>
        <div className="card">
          {PAYMENT_METHODS.map((m) => {
            const amount = money.find((row) => row.paid_by === m.id)?.amount ?? 0;
            const share = moneyIn > 0 ? Math.round((amount / moneyIn) * 100) : 0;
            return (
              <div className="method-row" key={m.id}>
                <span>
                  {m.icon} {m.label}
                </span>
                <div className="bar">
                  <div className={`bar-fill ${m.id}`} style={{ width: `${share}%` }} />
                </div>
                <strong>{formatMoney(amount)}</strong>
              </div>
            );
          })}
        </div>

        <h3>Top sellers</h3>
        <div className="card">
          {top.length === 0 && <p className="sheet-note">No sales yet.</p>}
          {top.map((t, i) => (
            <div className="history-row" key={t.product_id}>
              <span>
                <strong>
                  {i + 1}. {t.emoji} {t.name}
                </strong>
                <small>{t.qty} sold</small>
              </span>
              <strong>{formatMoney(t.amount)}</strong>
            </div>
          ))}
        </div>

        <h3>Recent sales</h3>
        <div className="card">
          {recent.length === 0 && <p className="sheet-note">No sales yet.</p>}
          {recent.map((r) => (
            <div className="history-row" key={r.id}>
              <span>
                <strong>{r.customer_name ?? 'Walk-in'}</strong>
                <small>
                  {formatTime(r.created_at)} · {methodLabel(r.paid_by)?.label}
                </small>
              </span>
              <strong>{formatMoney(r.total)}</strong>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
