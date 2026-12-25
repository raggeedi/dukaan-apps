import { useRef, useState } from 'react';
import { useQuery } from '@powersync/react';
import type { CustomerWithBalance } from '../screens/CreditScreen';
import { convert, currencyCode, currencySign, formatMoney, moneyInputMode, toMinor, typedMoney } from '../lib/money';
import { otherCurrencies, ratesPerDollar } from '../lib/shopMoney';
import { addOldDebt } from '../customers/customerActions';
import { OLD_DEBT } from '../sales/saleMoney';
import { useBusy } from '../lib/useBusy';
import { MoneySign } from './MoneySign';
import { t } from '../i18n/i18n';

type Props = { clients: CustomerWithBalance[]; onClose: () => void };

// Copying the shop's paper book: name, phone, what they still owe, save, and
// the form is ready for the next line of the book.
export function OldDebtsSheet({ clients, onClose }: Props) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [picked, setPicked] = useState<CustomerWithBalance | null>(null);
  const [amount, setAmount] = useState('');
  const [written, setWritten] = useState<{ name: string; amount: number }[]>([]);
  const nameBox = useRef<HTMLInputElement>(null);
  const saving = useBusy();

  // The paper book may be in other money (Sh.SL in a dollar shop): typed in
  // that money, saved in the shop's money at today's rate.
  const main = currencyCode();
  const others = otherCurrencies();
  const rates = ratesPerDollar();
  const [otherCur, setOtherCur] = useState<string | null>(null);
  const cur = otherCur ?? main;
  const foreign = cur !== main;
  const rateReady = [main, cur].every((c) => c === 'USD' || rates[c] > 0);
  const typed = toMinor(amount, cur);
  const value = !foreign ? typed : rateReady ? convert(typed, cur, main, rates) : 0;

  // Clients already in the app, so nobody is written twice.
  const words = name.trim().toLowerCase();
  const digits = phone.replace(/\D/g, '');
  const matches = picked
    ? []
    : clients
        .filter(
          (c) =>
            (words.length > 1 && (c.name ?? '').toLowerCase().includes(words)) ||
            (digits.length > 5 && (c.phone ?? '').replace(/\D/g, '').includes(digits)),
        )
        // The very same name first: it must be among the ones shown.
        .sort((a, b) => Number(sameName(b, words)) - Number(sameName(a, words)))
        .slice(0, 4);
  const twin = matches.find((c) => sameName(c, words));
  const { data: before } = useQuery<{ amount: number }>(
    'SELECT COALESCE(SUM(amount), 0) AS amount FROM credit_entries WHERE customer_id = ? AND sale_id IS NULL AND paid_by = ?',
    [picked?.id ?? '', OLD_DEBT],
  );
  const alreadyOld = picked ? (before[0]?.amount ?? 0) : 0;

  const ready = value > 0 && (picked !== null || (words !== '' && !twin));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!ready) return;
    await saving.run(async () => {
      await addOldDebt(picked ? { id: picked.id } : { name: name.trim(), phone: phone.trim() }, value);
      setWritten([{ name: picked?.name ?? name.trim(), amount: value }, ...written]);
      setName('');
      setPhone('');
      setPicked(null);
      setAmount('');
    });
    // After React has drawn the name box again.
    setTimeout(() => nameBox.current?.focus());
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <form className="sheet form" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <div className="sheet-header">
          <h2>📒 {t('Old debts')}</h2>
          <button type="button" className="link-button" onClick={onClose}>
            {t('Close')}
          </button>
        </div>
        <p className="sheet-note">
          {t('Copy your paper book here, one client at a time. It is added to what you demand from them. It is not counted as a sale or as money today.')}
        </p>

        {picked ? (
          <div className="client-row selected">
            <strong>{picked.name}</strong>
            <button type="button" className="link-button" onClick={() => setPicked(null)}>
              {t('Change')}
            </button>
          </div>
        ) : (
          <>
            <label>
              {t('Client name')} *
              <input ref={nameBox} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </label>
            <label>
              {t('Phone')}
              <input value={phone} inputMode="tel" onChange={(e) => setPhone(e.target.value)} placeholder={t('optional')} />
            </label>
            {matches.length > 0 && (
              <div className="field">
                {t('Already a client? Tap them:')}
                {matches.map((c) => (
                  <button type="button" className="client-row" key={c.id} onClick={() => setPicked(c)}>
                    <strong>{c.name}</strong>
                    <span>{c.phone ?? t('No phone')}</span>
                  </button>
                ))}
              </div>
            )}
            {twin && (
              <p className="form-warning">
                {t('You already have a client called {name}. Tap them above. If this is someone else, add something to the name.', { name: twin.name })}
              </p>
            )}
          </>
        )}
        {picked && picked.balance > 0 && alreadyOld === 0 && (
          <p className="sheet-note">{t('You already demand {money} from this client.', { money: formatMoney(picked.balance) })}</p>
        )}
        {picked && alreadyOld > 0 && (
          <p className="form-warning">
            {t('You already wrote an old debt of {money} for {name}. This is added to it.', { money: formatMoney(alreadyOld), name: picked.name })}
          </p>
        )}

        {others.length > 0 && (
          <div className="segmented cur">
            {[main, ...others].map((c) => (
              <button
                type="button"
                key={c}
                className={cur === c ? 'active' : ''}
                onClick={() => {
                  setOtherCur(c === main ? null : c);
                  setAmount('');
                }}
              >
                <MoneySign code={c} /> {c === 'USD' ? t('Dollar') : currencySign(c)}
              </button>
            ))}
          </div>
        )}
        {foreign && !rateReady && <p className="form-warning">{t('Set today’s rate in More → Money and payments.')}</p>}
        <label>
          {t('How much do you still demand?')} *
          <input
            inputMode={moneyInputMode(cur)}
            placeholder="0"
            value={amount}
            onChange={(e) => setAmount(typedMoney(e.target.value, cur))}
          />
        </label>
        {foreign && rateReady && typed > 0 && (
          <div className="change-box">
            <span className="small">
              {formatMoney(typed, cur)} · $1 = {(rates[cur === 'USD' ? main : cur] ?? 0).toLocaleString('en-US')}
            </span>
            <strong>{formatMoney(value)}</strong>
          </div>
        )}
        <button className="primary-button" type="submit" disabled={!ready || saving.busy}>
          {t('Save old debt')}
          {value > 0 ? ` · ${formatMoney(value)}` : ''}
        </button>

        {written.length > 0 && (
          <div className="old-debts-written">
            <div className="history-row">
              <strong>✓ {t('Written now: {n}', { n: written.length })}</strong>
              <strong>{formatMoney(written.reduce((sum, w) => sum + w.amount, 0))}</strong>
            </div>
            {written.map((w, i) => (
              <div className="history-row" key={written.length - i}>
                <span>{w.name}</span>
                <span className="amount you-demand">{formatMoney(w.amount)}</span>
              </div>
            ))}
          </div>
        )}
      </form>
    </div>
  );
}

const sameName = (c: CustomerWithBalance, words: string) => (c.name ?? '').trim().toLowerCase() === words;
