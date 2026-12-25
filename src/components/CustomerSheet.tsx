import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Customer } from '../db/schema';
import { convert, currencyCode, currencySign, formatMoney, fromMinor, moneyInputMode, toMinor, typedMoney } from '../lib/money';
import { otherCurrencies, ratesPerDollar } from '../lib/shopMoney';
import { Money, MoneySign } from './MoneySign';
import { methodInfo, type PaymentMethod } from '../lib/payments';
import { PayMethodPicker } from './PayMethodPicker';
import {
  entryLabel,
  groupByDay,
  historySql,
  isKeptMoney,
  isOldDebt,
  isUsedCredit,
  leftAfter,
  salePaidParts,
  sendCreditReminder,
  type HistoryEntry,
} from '../customers/creditReminder';
import { deleteCustomer, recordGiveBack, recordRepayment, updateCustomer } from '../customers/customerActions';
import { useSession } from '../session/SessionContext';
import { JoinClientSheet } from './JoinClientSheet';
import { formatTime } from '../lib/dates';
import { OldDebtBox } from './OldDebtBox';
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
  const saleHasOther = (e: HistoryEntry) => entries.some((o) => o.sale_id === e.sale_id && o.id !== e.id && !isUsedCredit(o) && !isKeptMoney(o));
  // Paid back in other money (Sh.So in a dollar shop): typed in that money,
  // saved in the shop's money at today's rate.
  const main = currencyCode();
  const others = otherCurrencies();
  const rates = ratesPerDollar();
  // (null = the shop's own, also when the owner changes it meanwhile.)
  const [otherCur, setPayCur] = useState<string | null>(null);
  const payCur = otherCur ?? main;
  const foreign = payCur !== main;
  const rateReady = [main, payCur].every((c) => c === 'USD' || rates[c] > 0);
  const typed = toMinor(amount, payCur);
  const converted = foreign ? (rateReady ? convert(typed, payCur, main, rates) : 0) : typed;
  // Paying "All" in other money pays exactly all: Sh.So 100,000 is $3.85,
  // which on its own would be Sh.So 100,100 and leave 100 over.
  const all = foreign && rateReady ? convert(balance, main, payCur, rates) : balance;
  const value = foreign && typed > 0 && (typed === all || Math.abs(converted - balance) <= 1) ? balance : converted;

  // Owner only: fix the client's name or phone (a wrong number sends
  // WhatsApp reminders to someone else).
  const { isOwner } = useSession();
  const [editing, setEditing] = useState(false);
  const [joining, setJoining] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  function startEdit() {
    setEditName(client?.name ?? '');
    setEditPhone(client?.phone ?? '');
    setEditing(true);
  }
  // Money the shop holds for the client (they left extra), given back to them.
  const [giveBack, setGiveBack] = useState('');
  const [giveBy, setGiveBy] = useState<PaymentMethod>('cash');
  const giveValue = Math.min(toMinor(giveBack), Math.max(0, -balance));

  // A double tap must not record the payment twice.
  const saving = useBusy();
  async function saveEdit() {
    if (editName.trim() === '') return;
    await saving.run(async () => {
      await updateCustomer(customerId, editName.trim(), editPhone.trim());
      setEditing(false);
    });
  }
  // A client added by mistake, with nothing in their history, can be deleted.
  const [sureDelete, setSureDelete] = useState(false);
  const { data: saleRows } = useQuery<{ n: number }>('SELECT count(*) AS n FROM sales WHERE customer_id = ?', [customerId]);
  const canDelete = entries.length === 0 && (saleRows[0]?.n ?? 0) === 0;
  async function removeClient() {
    if (!sureDelete) {
      setSureDelete(true); // the first tap asks to be sure
      return;
    }
    await saving.run(async () => {
      if (await deleteCustomer(customerId)) onClose();
      else setSureDelete(false);
    });
  }
  async function saveGiveBack() {
    if (giveValue <= 0) return;
    await saving.run(async () => {
      await recordGiveBack(customerId, giveValue, giveBy);
      setGiveBack('');
    });
  }
  async function savePayment() {
    if (value <= 0) return;
    await saving.run(async () => {
      await recordRepayment(customerId, value, paidBy);
      setAmount('');
    });
  }

  return (
    <div className="sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{client?.name}</h2>
          <div className="header-actions">
            {isOwner && !editing && (
              <button className="edit-pill" onClick={startEdit}>
                ✏️ {t('Edit')}
              </button>
            )}
            <button className="link-button" onClick={onClose}>
              {t('Close')}
            </button>
          </div>
        </div>
        {editing ? (
          <div className="client-picker">
            <input placeholder={t('Client name')} value={editName} onChange={(e) => setEditName(e.target.value)} autoFocus />
            <input placeholder={t('Phone (optional)')} inputMode="tel" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} />
            <div className="count-row">
              <button className="link-button" onClick={() => setEditing(false)}>
                {t('Cancel')}
              </button>
              <button className="secondary-button" disabled={editName.trim() === '' || saving.busy} onClick={saveEdit}>
                {t('Save client')}
              </button>
            </div>
            <button type="button" className="link-button" onClick={() => setJoining(true)}>
              🔗 {t('Added twice? Join with another client')}
            </button>
            {canDelete && (
              <button type="button" className={sureDelete ? 'danger-button' : 'danger-link'} disabled={saving.busy} onClick={removeClient}>
                🗑️ {sureDelete ? t('Yes, delete {name}', { name: client?.name ?? '' }) : t('Delete client')}
              </button>
            )}
          </div>
        ) : (
          <p className="sheet-note">{client?.phone ?? t('No phone')}</p>
        )}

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
        {balance < 0 && (
          <>
            <p className="sheet-note">{t('This is taken off their next purchase automatically.')}</p>
            <h3>{t('Give money back')}</h3>
            <div className="count-row">
              <input
                type="number"
                inputMode={moneyInputMode()}
                step="any"
                placeholder={t('Amount given back')}
                value={giveBack}
                onChange={(e) => setGiveBack(typedMoney(e.target.value))}
              />
              <button className="secondary-button" onClick={() => setGiveBack(fromMinor(-balance))}>
                {t('All')}
              </button>
            </div>
            {toMinor(giveBack) > -balance && (
              <p className="form-warning">{t('The shop only holds {money} for this client.', { money: formatMoney(-balance) })}</p>
            )}
            <PayMethodPicker value={giveBy} onPick={setGiveBy} style={{ marginTop: 10 }} />
            <button className="primary-button" disabled={giveValue <= 0 || saving.busy} onClick={saveGiveBack}>
              {t('Give back')}
              {giveValue > 0 ? ` · ${formatMoney(giveValue)}` : ''}
            </button>
          </>
        )}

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
                      setPayCur(c === main ? null : c);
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
                onChange={(e) => setAmount(typedMoney(e.target.value, payCur))}
              />
              <button className="secondary-button" onClick={() => setAmount(fromMinor(all, payCur))}>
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
            {/* More than they owe (often a typo, 50,000 for 5,000): the extra
                becomes money the shop holds for them, used on their next purchase. */}
            {value > balance && (
              <p className="form-warning">
                {t('That is more than you demand. {money} will be kept as their money for next time.', {
                  money: formatMoney(value - balance),
                })}
              </p>
            )}
            <PayMethodPicker value={paidBy} onPick={setPaidBy} style={{ marginTop: 10 }} />
            <button className="primary-button" disabled={value <= 0 || saving.busy} onClick={savePayment}>
              {t('Save payment')}
              {value > 0 ? ` · ${formatMoney(value)}` : ''}
            </button>
          </>
        )}

        {isOwner && <OldDebtBox customerId={customerId} oldDebt={entries.filter(isOldDebt).reduce((sum, e) => sum + e.amount, 0)} />}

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
                  <span className={e.amount > 0 && (isOldDebt(e) || (!!e.sale_id && !isUsedCredit(e))) ? 'amount you-demand' : 'amount paid'}>
                    {e.amount > 0 ? '+' : '−'}
                    {formatMoney(Math.abs(e.amount))}
                  </span>
                </div>
                {/* A sale: the whole bill, what they paid then and how, and what they owe. */}
                {e.returns && !(isKeptMoney(e) && saleHasOther(e)) && (
                  <div className="bill-pills">
                    <span>{t('Returned {money}', { money: formatMoney(-(e.bill ?? 0)) })}</span>
                    {(e.paid_then ?? 0) < 0 &&
                      salePaidParts(e).map((p) => (
                        <span className="paid" key={p.by}>
                          {t('Given back')} {formatMoney(-p.amount)} · {tWord(methodInfo(p.by)?.label ?? '')}
                        </span>
                      ))}
                  </div>
                )}
                {e.sale_id && !e.returns && e.bill != null && !(isUsedCredit(e) && saleHasOther(e)) && (
                  <div className="bill-pills">
                    <span>{t('Bill {money}', { money: formatMoney(e.bill) })}</span>
                    {(e.paid_then ?? 0) > 0 &&
                      salePaidParts(e).map((p) => (
                        <span className="paid" key={p.by}>
                          {t('Paid {money}', { money: formatMoney(p.amount) })} · {tWord(methodInfo(p.by)?.label ?? '')}
                        </span>
                      ))}
                    {e.amount > 0 && !isUsedCredit(e) && <span className="owes">{t('You demand {money}', { money: formatMoney(e.amount) })}</span>}
                  </div>
                )}
                <small className="left-after">{t('Left after this: {money}', { money: formatMoney(left.get(e.id) ?? 0) })}</small>
              </div>
            ))}
          </div>
        ))}
      </div>
      {joining && client && (
        <JoinClientSheet
          client={client}
          balance={balance}
          onClose={() => setJoining(false)}
          onJoined={() => {
            setJoining(false);
            setEditing(false);
          }}
        />
      )}
    </div>
  );
}
