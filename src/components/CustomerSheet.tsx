import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { CreditEntry, Customer } from '../db/schema';
import { formatMoney } from '../lib/money';
import { PAYMENT_METHODS, type PaymentMethod } from '../lib/payments';
import { recordRepayment } from '../customers/customerActions';
import { formatTime } from '../lib/dates';

type Props = { customerId: string; onClose: () => void };

// One client's page in the credit book: balance, "Record payment", history.
export function CustomerSheet({ customerId, onClose }: Props) {
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState<PaymentMethod>('cash');

  // These queries re-run by themselves, so the balance and history
  // update the moment a payment is saved.
  const { data: people } = useQuery<Customer>('SELECT * FROM customers WHERE id = ?', [customerId]);
  const { data: entries } = useQuery<CreditEntry>(
    'SELECT * FROM credit_entries WHERE customer_id = ? ORDER BY datetime(created_at) DESC',
    [customerId],
  );
  const client = people[0];
  const balance = entries.reduce((sum, e) => sum + (e.amount ?? 0), 0);
  const value = Math.round(Number(amount) || 0);

  async function savePayment() {
    if (value <= 0) return;
    await recordRepayment(customerId, value, paidBy);
    setAmount('');
  }

  const methodLabel = (id: string | null) => PAYMENT_METHODS.find((m) => m.id === id)?.label ?? '';
  // Plain words for one line of history.
  function historyLabel(e: CreditEntry) {
    const amount = e.amount ?? 0;
    if (!e.sale_id) return `Paid · ${methodLabel(e.paid_by)}`;
    return amount > 0 ? 'Sale · paid less' : 'Sale · paid extra';
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{client?.name}</h2>
          <button className="link-button" onClick={onClose}>Close</button>
        </div>
        <p className="sheet-note">{client?.phone ?? 'No phone'}</p>

        {/* Above 0: you demand money from the client. Below 0: they demand it from you. */}
        <div className={balance > 0 ? 'change-box credit' : balance < 0 ? 'change-box demand' : 'change-box'}>
          <span>{balance > 0 ? 'You demand' : balance < 0 ? 'Client demands' : 'Clear'}</span>
          <strong>{formatMoney(Math.abs(balance))}</strong>
        </div>
        {balance < 0 && (
          <p className="sheet-note">This is taken off their next purchase automatically.</p>
        )}

        {balance > 0 && (
          <>
            <h3>Record payment</h3>
            <div className="count-row">
              <input
                type="number"
                inputMode="numeric"
                placeholder="Amount paid"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <button className="secondary-button" onClick={() => setAmount(String(balance))}>
                All
              </button>
            </div>
            <div className="pay-methods" style={{ marginTop: 10 }}>
              {PAYMENT_METHODS.map((m) => (
                <button
                  key={m.id}
                  className={`pay-method ${m.id} ${paidBy === m.id ? 'active' : ''}`}
                  onClick={() => setPaidBy(m.id)}
                >
                  <span>{m.icon}</span>
                  {m.label}
                </button>
              ))}
            </div>
            <button className="primary-button" disabled={value <= 0} onClick={savePayment}>
              Save payment{value > 0 ? ` · ${formatMoney(value)}` : ''}
            </button>
          </>
        )}

        <h3>History</h3>
        {entries.length === 0 && <p className="sheet-note">No credit yet.</p>}
        {entries.map((e) => (
          <div className="history-row" key={e.id}>
            <span>
              <strong>{historyLabel(e)}</strong>
              <small>{formatTime(e.created_at)}</small>
            </span>
            <span className={(e.amount ?? 0) > 0 ? 'amount you-demand' : 'amount paid'}>
              {(e.amount ?? 0) > 0 ? '+' : '−'}
              {formatMoney(Math.abs(e.amount ?? 0))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
