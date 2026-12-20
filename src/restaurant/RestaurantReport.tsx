import { useState } from 'react';
import { staffName } from '../lib/staffName';
import { useQuery } from '@powersync/react';
import { formatMoney, formatShort, moneyInputMode, moneyNumber, toMinor } from '../lib/money';
import { formatTime } from '../lib/dates';
import { PayMethodPicker } from '../components/PayMethodPicker';
import { useSession } from '../session/SessionContext';
import { t, tn, tWord } from '../i18n/i18n';
import { useBusy } from '../lib/useBusy';
import { addExpense, removeExpense } from './restaurantActions';
import { OrdersReport, useFoodLost } from './PayLater';

type Props = { start: string; end: string };

type Expense = { id: string; amount: number; note: string | null; created_at: string; staff_name: string | null };

// Extra cards on the Report for a restaurant: the day's real profit
// (sales − food cost − what was spent) and the list of money spent.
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
  const sales = totals[0]?.sales ?? 0;
  const food = totals[0]?.food ?? 0;
  const spent = expenses.reduce((sum, e) => sum + e.amount, 0);
  // Food cooked for an order that was then cancelled or taken off.
  const lost = useFoodLost(start, end);
  const profit = sales - food - spent - lost;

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
            <strong className="c-neg">− {moneyNumber(food)}</strong>
          </div>
          <div className="math-line">
            <span>{t('Money spent (gas, market, staff)')}</span>
            <strong className="c-neg">− {moneyNumber(spent)}</strong>
          </div>
          {lost > 0 && (
            <div className="math-line">
              <span>{t('Food cooked but not paid for')}</span>
              <strong className="c-neg">− {moneyNumber(lost)}</strong>
            </div>
          )}
          <div className="math-line total">
            <span>{t('Profit')}</span>
            <strong className={profit < 0 ? 'c-neg' : 'c-pos'}>{formatMoney(profit)}</strong>
          </div>
        </div>
      )}

      {isOwner && <OrdersReport start={start} end={end} />}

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
                {e.staff_name ? ` · ${t('Written by {name}', { name: staffName(e.staff_name) })}` : ''}
              </small>
            </span>
            <strong className="c-neg">
              −{moneyNumber(e.amount)}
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

  const saving = useBusy(); // a double tap must not write the expense twice
  const save = () =>
    saving.run(async () => {
      await addExpense(toMinor(amount), note, paidBy);
      onClose();
    });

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
          <input inputMode={moneyInputMode()} value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} autoFocus />
        </label>
        <PayMethodPicker value={paidBy} onPick={setPaidBy} />
        <button className="primary-button" disabled={!(toMinor(amount) > 0) || saving.busy} onClick={save}>
          {t('Save')}
        </button>
      </div>
    </div>
  );
}
