import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Customer } from '../db/schema';
import { formatMoney } from '../lib/money';
import { PAYMENT_METHODS, type PaymentMethod } from '../lib/payments';
import {
  entryLabel,
  groupByDay,
  HISTORY_SQL,
  sendCreditReminder,
  type HistoryEntry,
} from '../customers/creditReminder';
import { recordRepayment } from '../customers/customerActions';
import { formatTime } from '../lib/dates';
import { WhatsAppIcon } from './WhatsAppIcon';
import { t, tWord } from '../i18n/i18n';

type Props = { customerId: string; onClose: () => void };

// One client's page in the credit book: balance, "Record payment", history.
export function CustomerSheet({ customerId, onClose }: Props) {
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState<PaymentMethod>('cash');

  // These queries re-run by themselves, so the balance and history
  // update the moment a payment is saved.
  const { data: people } = useQuery<Customer>('SELECT * FROM customers WHERE id = ?', [customerId]);
  // Every book entry, newest first, with what was bought (see creditReminder.ts).
  const { data: entries } = useQuery<HistoryEntry>(HISTORY_SQL, [customerId]);
  const client = people[0];
  const balance = entries.reduce((sum, e) => sum + (e.amount ?? 0), 0);
  const value = Math.round(Number(amount) || 0);

  async function savePayment() {
    if (value <= 0) return;
    await recordRepayment(customerId, value, paidBy);
    setAmount('');
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{client?.name}</h2>
          <button className="link-button" onClick={onClose}>
            {t('Close')}
          </button>
        </div>
        <p className="sheet-note">{client?.phone ?? t('No phone')}</p>

        {/* Above 0: you demand money from the client. Below 0: they demand it from you. */}
        <div className={balance > 0 ? 'change-box credit' : balance < 0 ? 'change-box demand' : 'change-box'}>
          <span>{balance > 0 ? t('You demand') : balance < 0 ? t('Client demands') : t('Clear')}</span>
          <strong>{formatMoney(Math.abs(balance))}</strong>
        </div>
        {balance > 0 && client?.phone && (
          <button className="whatsapp-button" onClick={() => sendCreditReminder(customerId)}>
            <WhatsAppIcon size={22} /> {t('Send reminder on WhatsApp')}
          </button>
        )}
        {balance < 0 && <p className="sheet-note">{t('This is taken off their next purchase automatically.')}</p>}

        {balance > 0 && (
          <>
            <h3>{t('Record payment')}</h3>
            <div className="count-row">
              <input
                type="number"
                inputMode="numeric"
                placeholder={t('Amount paid')}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <button className="secondary-button" onClick={() => setAmount(String(balance))}>
                {t('All')}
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
                  {tWord(m.label)}
                </button>
              ))}
            </div>
            <button className="primary-button" disabled={value <= 0} onClick={savePayment}>
              {t('Save payment')}
              {value > 0 ? ` · ${formatMoney(value)}` : ''}
            </button>
          </>
        )}

        <h3>{t('History')}</h3>
        {entries.length === 0 && <p className="sheet-note">{t('No credit yet.')}</p>}
        {/* History by day: "Mon 14 Dec", then that day's entries with what was bought. */}
        {groupByDay(entries).map((d) => (
          <div key={d.day}>
            <p className="history-day">{d.day}</p>
            {d.entries.map((e) => (
              <div className="history-row" key={e.id}>
                <span>
                  <strong>{entryLabel(e)}</strong>
                  <small>{e.items ?? formatTime(e.created_at)}</small>
                </span>
                <span className={e.amount > 0 ? 'amount you-demand' : 'amount paid'}>
                  {e.amount > 0 ? '+' : '−'}
                  {formatMoney(Math.abs(e.amount))}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
