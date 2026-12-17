import { useState } from 'react';
import { useQuery } from '@powersync/react';
import { formatMoney, formatShort } from '../lib/money';
import { formatTime } from '../lib/dates';
import { PAYMENT_METHODS } from '../lib/payments';
import { useSession } from '../session/SessionContext';
import { t, tn, tWord } from '../i18n/i18n';
import { KIND_ICON } from './orders';
import { addExpense, removeExpense } from './restaurantActions';

type Props = { start: string; end: string };

type Expense = { id: string; amount: number; note: string | null; created_at: string; staff_name: string | null };

// Extra cards on the Report for a restaurant: the day's real profit
// (sales − food cost − what was spent), where sales came from (tables,
// takeaway, delivery), and the list of money spent.
export function RestaurantReport({ start, end }: Props) {
  const { isOwner } = useSession();
  const [adding, setAdding] = useState(false);

  const { data: totals } = useQuery<{ sales: number; food: number }>(
    `SELECT (SELECT COALESCE(SUM(total), 0) FROM sales WHERE datetime(created_at) >= ? AND datetime(created_at) < ?) AS sales,
            (SELECT COALESCE(SUM(i.qty * i.unit_cost), 0) FROM sale_items i JOIN sales s ON s.id = i.sale_id
             WHERE datetime(s.created_at) >= ? AND datetime(s.created_at) < ?) AS food`,
    [start, end, start, end],
  );
  const { data: expenses } = useQuery<Expense>(
    `SELECT e.id, e.amount, e.note, e.created_at, st.name AS staff_name
     FROM expenses e LEFT JOIN staff st ON st.id = e.staff_id
     WHERE datetime(e.created_at) >= ? AND datetime(e.created_at) < ?
     ORDER BY datetime(e.created_at) DESC`,
    [start, end],
  );
  // Paid orders, by kind: tables, takeaway, delivery.
  const { data: byKind } = useQuery<{ kind: string; count: number; amount: number }>(
    `SELECT o.kind, COUNT(*) AS count, SUM(s.total) AS amount
     FROM sales s JOIN orders o ON o.sale_id = s.id
     WHERE datetime(s.created_at) >= ? AND datetime(s.created_at) < ?
     GROUP BY o.kind`,
    [start, end],
  );

  const sales = totals[0]?.sales ?? 0;
  const food = totals[0]?.food ?? 0;
  const spent = expenses.reduce((sum, e) => sum + e.amount, 0);
  const profit = sales - food - spent;
  const kinds = [
    { id: 'table', label: t('Tables') },
    { id: 'takeaway', label: t('Takeaway') },
    { id: 'delivery', label: t('Delivery') },
  ];

  return (
    <>
      {isOwner && (
        <div className="card profit-math">
          <h3 className="card-title">{t('Profit after costs')}</h3>
          <div className="math-line">
            <span>{t('Sales')}</span>
            <strong className="c-pos">{formatMoney(sales)}</strong>
          </div>
          <div className="math-line">
            <span>{t('Food cost (from your menu)')}</span>
            <strong className="c-neg">− {food.toLocaleString('en-US')}</strong>
          </div>
          <div className="math-line">
            <span>{t('Money spent (gas, market, staff)')}</span>
            <strong className="c-neg">− {spent.toLocaleString('en-US')}</strong>
          </div>
          <div className="math-line total">
            <span>{t('Profit')}</span>
            <strong className={profit < 0 ? 'c-neg' : 'c-pos'}>{formatMoney(profit)}</strong>
          </div>
        </div>
      )}

      <div className="card">
        <h3 className="card-title">{t('Where sales came from')}</h3>
        <div className="kind-boxes">
          {kinds.map((k) => {
            const row = byKind.find((r) => r.kind === k.id);
            return (
              <div key={k.id}>
                <small>
                  {KIND_ICON[k.id]} {k.label}
                </small>
                <strong>{formatShort(row?.amount ?? 0)}</strong>
                <span>{tn(row?.count ?? 0, '{n} bill', '{n} bills')}</span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card">
        <h3 className="card-title">
          {t('Money spent')} · {formatMoney(spent)}
        </h3>
        {expenses.length === 0 && <p className="sheet-note">{t('Nothing written down yet.')}</p>}
        {expenses.map((e) => (
          <div className="history-row" key={e.id}>
            <span>
              <strong>{e.note ? tWord(e.note) : t('Spent')}</strong>
              <small>
                {formatTime(e.created_at)}
                {e.staff_name ? ` · ${t('Written by {name}', { name: e.staff_name })}` : ''}
              </small>
            </span>
            <strong className="c-neg">
              −{e.amount.toLocaleString('en-US')}
              {isOwner && (
                <button
                  className="link-button remove-x"
                  aria-label={t('Remove')}
                  onClick={() => window.confirm(t('Remove this?')) && removeExpense(e.id)}
                >
                  ✕
                </button>
              )}
            </strong>
          </div>
        ))}
        <button className="secondary-button" onClick={() => setAdding(true)}>
          ＋ {t('Write down money spent')}
        </button>
      </div>

      {adding && <ExpenseSheet onClose={() => setAdding(false)} />}
    </>
  );
}

// "Gas 30,000", "Market 85,000": money taken out for the restaurant today.
function ExpenseSheet({ onClose }: { onClose: () => void }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [paidBy, setPaidBy] = useState('cash');
  const quick = [t('Gas / charcoal'), t('Market (meat, rice, vegetables)'), t('Staff pay'), t('Rent'), t('Water / power')];

  async function save() {
    await addExpense(Math.round(Number(amount)), note, paidBy);
    onClose();
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet form" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{t('Money spent')}</h2>
          <button className="link-button" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>
        <label>
          {t('What for?')}
          <input value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <div className="chiprow">
          {quick.map((q) => (
            <button key={q} type="button" className={note === q ? 'chip active' : 'chip'} onClick={() => setNote(q)}>
              {q}
            </button>
          ))}
        </div>
        <label>
          {t('Amount')}
          <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} autoFocus />
        </label>
        <div className="pay-methods">
          {PAYMENT_METHODS.map((m) => (
            <button key={m.id} type="button" className={`pay-method ${m.id} ${paidBy === m.id ? 'active' : ''}`} onClick={() => setPaidBy(m.id)}>
              <span>{m.icon}</span>
              {tWord(m.label)}
            </button>
          ))}
        </div>
        <button className="primary-button" disabled={!(Number(amount) > 0)} onClick={save}>
          {t('Save')}
        </button>
      </div>
    </div>
  );
}
