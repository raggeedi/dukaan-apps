import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Customer } from '../db/schema';
import { convert, currencyCode, currencySign, formatMoney, fromMinor, moneyInputMode, toMinor } from '../lib/money';
import { otherCurrencies, ratesPerDollar } from '../lib/shopMoney';
import { Money, MoneySign } from './MoneySign';
import { methodInfo, type PaymentMethod } from '../lib/payments';
import { PayMethodPicker } from './PayMethodPicker';
import {
  entryLabel,
  groupByDay,
  historySql,
  isUsedCredit,
  leftAfter,
  sendCreditReminder,
  type HistoryEntry,
} from '../customers/creditReminder';
import { recordRepayment } from '../customers/customerActions';
import { formatTime } from '../lib/dates';
import { WhatsAppIcon } from './WhatsAppIcon';
import { t, tWord } from '../i18n/i18n';
import { useBusy } from '../lib/useBusy';

type Props = { customerId: string; onClose: () => void };

// One client's page in the credit book: balance, "Record payment", history.
export function CustomerSheet({ customerId, onClose }: Props) {
  const [amount, setAmount] = useState('');
  const [paidBy, setPaidBy] = useState<PaymentMethod>('cash');

  // These queries re-run by themselves, so the balance and history
  // update the moment a payment is saved.
  const { data: people } = useQuery<Customer>('SELECT * FROM customers WHERE id = ?', [customerId]);
  // Every book entry, newest first, with what was bought (see creditReminder.ts).
  const { data: entries } = useQuery<HistoryEntry>(historySql(), [customerId]);
  const client = people[0];
  const balance = entries.reduce((sum, e) => sum + (e.amount ?? 0), 0);
  // What was left in the book after each entry, by entry id.
  const left = new Map(leftAfter(entries).map((v, i) => [entries[i].id, v]));
  // A sale can have two entries: the client's own money used up, and what
  // they still owe (or left extra). The bill is shown once, on the second.
  const saleHasOther = (e: HistoryEntry) => entries.some((o) => o.sale_id === e.sale_id && o.id !== e.id && !isUsedCredit(o));
  // Paid back in other money (Sh.So in a dollar shop): typed in that money,
  // saved in the shop's money at today's rate.
  const main = currencyCode();
  const others = otherCurrencies();
  const rates = ratesPerDollar();
  const [payCur, setPayCur] = useState(main);
  const foreign = payCur !== main;
  const rateReady = [main, payCur].every((c) => c === 'USD' || rates[c] > 0);
  const typed = toMinor(amount, payCur);
  const converted = foreign ? (rateReady ? convert(typed, payCur, main, rates) : 0) : typed;
  // Paying "All" in other money can come out a cent off after rounding.
  const value = Math.abs(converted - balance) <= 1 && foreign ? balance : converted;

  // A double tap must not record the payment twice.
  const saving = useBusy();
  async function savePayment() {
    if (value <= 0) return;
    await saving.run(async () => {
      await recordRepayment(customerId, value, paidBy);
      setAmount('');
    });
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
            {others.length > 0 && (
              <div className="segmented cur">
                {[main, ...others].map((c) => (
                  <button
                    key={c}
                    className={payCur === c ? 'active' : ''}
                    onClick={() => {
                      setPayCur(c);
                      setAmount('');
                    }}
                  >
                    <MoneySign code={c} /> {c === 'USD' ? t('Dollar') : currencySign(c)}
                  </button>
                ))}
              </div>
            )}
            {foreign && !rateReady && <p className="form-warning">{t('Set today’s rate in More → Money and payments.')}</p>}
            <div className="count-row">
              <input
                type="number"
                inputMode={moneyInputMode(payCur)}
                step="any"
                placeholder={t('Amount paid')}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <button className="secondary-button" onClick={() => setAmount(fromMinor(foreign ? convert(balance, main, payCur, rates) : balance, payCur))}>
                {t('All')}
              </button>
            </div>
            {foreign && rateReady && typed > 0 && (
              <div className="change-box">
                <span className="small">
                  {formatMoney(typed, payCur)} · $1 = {(rates[payCur === 'USD' ? main : payCur] ?? 0).toLocaleString('en-US')}
                </span>
                <strong>
                  <Money amount={value} size={22} />
                </strong>
              </div>
            )}
            <PayMethodPicker value={paidBy} onPick={setPaidBy} style={{ marginTop: 10 }} />
            <button className="primary-button" disabled={value <= 0 || saving.busy} onClick={savePayment}>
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
              <div className="history-entry" key={e.id}>
                <div className="history-row">
                  <span>
                    <strong>
                      {entryLabel(e)} · {formatTime(e.created_at)}
                    </strong>
                    {e.items && <small>{e.items}</small>}
                  </span>
                  <span className={e.amount > 0 && !isUsedCredit(e) ? 'amount you-demand' : 'amount paid'}>
                    {e.amount > 0 ? '+' : '−'}
                    {formatMoney(Math.abs(e.amount))}
                  </span>
                </div>
                {/* A sale: the whole bill, what they paid then and how, and what they owe. */}
                {e.sale_id && e.bill != null && !(isUsedCredit(e) && saleHasOther(e)) && (
                  <div className="bill-pills">
                    <span>{t('Bill {money}', { money: formatMoney(e.bill) })}</span>
                    {(e.paid_then ?? 0) > 0 && (
                      <span className="paid">
                        {t('Paid {money}', { money: formatMoney(e.paid_then ?? 0) })} · {tWord(methodInfo(e.sale_paid_by)?.label ?? '')}
                      </span>
                    )}
                    {e.amount > 0 && !isUsedCredit(e) && <span className="owes">{t('Owes {money}', { money: formatMoney(e.amount) })}</span>}
                  </div>
                )}
                <small className="left-after">{t('Left after this: {money}', { money: formatMoney(left.get(e.id) ?? 0) })}</small>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
