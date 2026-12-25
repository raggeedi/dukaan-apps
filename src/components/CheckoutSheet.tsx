import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Customer } from '../db/schema';
import { convert, currencyCode, currencySign, MAX_MONEY, decimalsOf, formatMoney, notTooBig, toMinor, typedMoney } from '../lib/money';
import { methodInfo, payMethods, type PaymentMethod } from '../lib/payments';
import { PayMethodPicker } from './PayMethodPicker';
import { otherCurrencies, ratesPerDollar, setRatesPerDollar } from '../lib/shopMoney';
import { saveRates } from '../settings/settingsActions';
import { useSession } from '../session/SessionContext';
import { Money, MoneySign } from './MoneySign';
import { addCustomer, sameClient } from '../customers/customerActions';
import { t, tWord } from '../i18n/i18n';
import { useCashKeys } from '../lib/useCashKeys';
import { useBusy } from '../lib/useBusy';
import { receiptChoices, receiptSettings, type ReceiptChoice } from '../receipts/receiptSettings';

export type CheckoutChoice = {
  customerId: string | null; // null = walk-in
  paidBy: PaymentMethod;
  // In the shop's money, even when paid in other money. Cash: what was handed
  // over. Phone money: the part that came (null = the whole amount came).
  cashGiven: number | null;
  // Mobile money and cash together: the part that came by phone, in the shop's
  // money. paidBy is then 'cash', and cashGiven only the cash.
  mobileBy: PaymentMethod | null;
  mobileAmount: number;
  clientCredit: number; // money we hold for this client, used up on this sale
  keepExtra: boolean; // client overpaid: keep the extra in the book
  // Paid in other money (e.g. Sh.SL in a dollar shop): which, how much, and the rate.
  paidCurrency: string | null;
  paidAmount: number | null;
  paidRate: number | null;
  // The change handed back, in the money it was paid in (for the message).
  paidChange: number | null;
  // Receipt for this sale (only when the shop switched receipts on in More).
  receipt: ReceiptChoice;
};

// Common notes for the quick buttons under the keypad, as people say them.
const NOTES: Record<string, number[]> = {
  UGX: [5000, 10000, 20000],
  KES: [500, 1000, 2000],
  TZS: [5000, 10000, 20000],
  RWF: [2000, 5000, 10000],
  ETB: [100, 200, 500],
  BDT: [500, 1000, 2000],
  USD: [10, 20, 50],
  SOS: [10000, 50000, 100000],
  SLSH: [5000, 10000, 50000],
};

type Props = {
  total: number;
  // A known client (a restaurant order for a regular): picked already.
  initialCustomerId?: string | null;
  backLabel?: string; // words on the back link (default: Back to cart)
  // Saves the sale. While it runs, Confirm can't be tapped again.
  onConfirm: (choice: CheckoutChoice) => Promise<void> | void;
  onBack: () => void;
};

// The second step of selling, after the cart:
// 1) who is buying (walk-in or a saved client), 2) how they pay,
// 3) cash given: change, or for a client the difference goes in the book.
export function CheckoutSheet({ total, initialCustomerId = null, backLabel, onConfirm, onBack }: Props) {
  const [buyer, setBuyer] = useState<'walkin' | 'client'>(initialCustomerId ? 'client' : 'walkin');
  const [picked, setCustomerId] = useState<string | null>(initialCustomerId);
  const [search, setSearch] = useState('');
  const [addingClient, setAddingClient] = useState(false);
  // While a new client is being written, nobody is chosen: the sale went to the
  // client tapped before, who is no longer on the screen.
  const customerId = addingClient ? null : picked;
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [same, setSame] = useState(''); // that client is in the app already: asked once
  const [oneWay, setOneWay] = useState<PaymentMethod>('cash');
  // Mobile money and cash together: type what came by phone, the rest is cash.
  const [together, setTogether] = useState(false);
  const phoneWays = payMethods().filter((m) => m.id !== 'cash');
  const [phoneWay, setPhoneWay] = useState<PaymentMethod | null>(null);
  const mobileBy = phoneWays.find((m) => m.id === phoneWay)?.id ?? phoneWays[0]?.id ?? null;
  const [mobileSent, setMobileSent] = useState(''); // as typed, in the shop's money
  // Which money the buyer pays in: the shop's own, or one of the others it takes.
  const main = currencyCode();
  // (null = the shop's own, also when the owner changes it meanwhile.)
  const [otherCur, setPayCur] = useState<string | null>(null);
  const payCur = otherCur ?? main;
  const others = otherCurrencies();
  const { isOwner } = useSession();
  // Today's rate, "$1 = 26,000 Sh.So". The owner can type it here; it is used
  // for this sale and saved for the next ones.
  const [typedRates, setTypedRates] = useState<Record<string, string>>({});
  const [editingRate, setEditingRate] = useState(false);
  const rates: Record<string, number> = { ...ratesPerDollar() };
  for (const [code, text] of Object.entries(typedRates)) {
    const n = Number(text.replace(/,/g, ''));
    if (n > 0) rates[code] = n;
    else delete rates[code];
  }
  // The cash typed on the keypad, as shown ("12.50" or "85000"), in payCur.
  const [cashGiven, setCashGiven] = useState('');
  // Phone money (Zaad, eDahab ...): did the whole amount come, or only part?
  // For a part, the amount that came as typed ("20" or "20.50"), in payCur.
  const [partOnly, setPartOnly] = useState(false);
  const [partSent, setPartSent] = useState('');
  // When a client pays extra: keep it in the book (true) or give change (false).
  const [keepExtra, setKeepExtra] = useState(true);
  // A double tap on Confirm must not save the sale twice.
  const saving = useBusy();
  const addingSave = useBusy();
  // No receipt, Print or WhatsApp: starts on what the owner chose in More.
  const choices = receiptChoices();
  const [receipt, setReceipt] = useState<ReceiptChoice>(receiptSettings().startOn);

  // Clients whose name or phone matches the search box. A phone's keyboard adds
  // a space after a word it finishes: "Amina " must still find Amina.
  const words = search.trim();
  const digits = /^[\d\s+-]+$/.test(words) ? words.replace(/\D/g, '') : '';
  const { data: clients } = useQuery<Customer>(
    // The phone is found with or without the spaces it was saved with.
    `SELECT * FROM customers WHERE joined_to IS NULL AND (name LIKE ? OR (? != '' AND replace(replace(replace(phone, ' ', ''), '-', ''), '+', '') LIKE ?)) ORDER BY name LIMIT 20`,
    [`%${words}%`, digits, `%${digits}%`],
  );

  // The chosen client, shown even when the search or the 20 rows leave them
  // out: the sale must never go to someone who isn't on the screen.
  const { data: chosenRows } = useQuery<Customer>('SELECT * FROM customers WHERE id = ?', [customerId ?? '']);
  const shownClients = [...chosenRows.filter((c) => c.id === customerId && !clients.some((o) => o.id === c.id)), ...clients];

  const isClient = buyer === 'client' && customerId !== null;

  // The selected client's balance in the book (+ you demand, − client demands).
  const { data: balanceRows } = useQuery<{ id: string; balance: number }>(
    'SELECT ? AS id, COALESCE(SUM(amount), 0) AS balance FROM credit_entries WHERE customer_id = ?',
    [customerId ?? '', customerId ?? ''],
  );
  // For a moment after picking a client the balance is not there yet, or still
  // the last client's. Paying waits for it: a fast tap on Exact took the whole
  // bill and left out the money this client has with the shop.
  const balanceRow = balanceRows.find((r) => r.id === customerId);
  const balanceReady = !isClient || !!balanceRow;
  const balance = isClient ? (balanceRow?.balance ?? 0) : 0;
  // If the client demands money from us, it is used up first on this sale.
  const clientCredit = Math.min(Math.max(0, -balance), total);
  const leftToPay = total - clientCredit;
  // Both ways: from here on it is a cash payment of what the phone money left.
  // (With nothing left to pay there is nothing to split.)
  const both = together && mobileBy !== null && leftToPay > 0;
  const paidBy: PaymentMethod = both ? 'cash' : oneWay;
  const mobileTyped = both ? toMinor(mobileSent, main) : 0;
  const mobileTooMuch = mobileTyped >= leftToPay; // that is no split any more
  const mobileAmount = mobileTooMuch ? 0 : mobileTyped;
  const toPay = leftToPay - mobileAmount;

  // What they must pay now, in the money they pay with (8,500 Sh.SL for $1).
  const foreign = payCur !== main;
  // The shilling of the two (the dollar needs no rate).
  const rateCodes = foreign ? [main, payCur].filter((c) => c !== 'USD') : [];
  const rateReady = rateCodes.every((c) => rates[c] > 0);
  const due = foreign ? (rateReady ? convert(toPay, main, payCur, rates) : 0) : toPay;
  // What they hand over now, in payCur: the cash typed, the part that came by
  // phone, or (phone money in full) exactly what they must pay.
  // (With nothing left to pay the part box is hidden: what it said doesn't count.)
  const partTyped = paidBy !== 'cash' && partOnly && toPay > 0;
  const given = paidBy === 'cash' ? toMinor(cashGiven, payCur) : partTyped ? toMinor(partSent, payCur) : due;
  // Difference = what they hand over minus what they must pay now (in payCur).
  const difference = given - due;
  // The same cash in the shop's money, for the sale and the book. Paying the
  // exact amount is exactly the total (no rounding left over).
  const givenMain = !foreign
    ? given
    : given === due
      ? toPay
      : difference > 0
        ? Math.max(toPay, convert(given, payCur, main, rates)) // never a cent short from rounding
        : convert(given, payCur, main, rates);
  // Handy buttons under the keypad: the exact amount and common notes.
  const scale = 10 ** decimalsOf(payCur);
  const quickAmounts = [due, ...(NOTES[payCur] ?? [5000, 10000, 20000]).map((n) => n * scale)];

  function pickCurrency(code: string) {
    setPayCur(code === main ? null : code);
    setCashGiven('');
    setPartSent('');
  }

  // The big keypad: each key adds digits to the cash given, ⌫ removes one.
  // Dollars have a "." key for cents in place of "000".
  function pressKey(key: string) {
    if (key === '⌫') setCashGiven((v) => v.slice(0, -1));
    else if (key === '.') setCashGiven((v) => (v.includes('.') ? v : (v || '0') + '.'));
    else
      setCashGiven((v) => {
        const next = (v + key).replace(/^0+(?=\d)/, '');
        const cents = next.split('.')[1];
        return cents && cents.length > decimalsOf(payCur) ? v : notTooBig(next, payCur);
      });
  }
  // On a computer the cash is typed on its keyboard too, not only on these keys.
  const cashShown = paidBy === 'cash' && rateReady && (!both || mobileAmount > 0);
  function typeKey(key: string) {
    if (key === '⌫') pressKey(key);
    else setCashGiven((v) => typedMoney((v + key).replace(/^0+(?=\d)/, ''), payCur));
  }
  useCashKeys(typeKey, cashGiven, setCashGiven, cashShown && !saving.busy);
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', decimalsOf(payCur) ? '.' : '000', '0', '⌫'];
  const show = (n: number) => formatMoney(n, payCur);

  const buyerReady = buyer === 'walkin' || customerId !== null;
  // A client may pay less (you demand the rest). A walk-in must pay in full.
  // Nothing left to pay (the client's money covers it): no cash to type.
  // Phone money: a part must be typed, be less than the bill, and only a client can owe.
  const partReady = !partTyped || (partSent !== '' && difference < 0 && isClient);
  const paymentReady =
    rateReady && balanceReady && givenMain <= MAX_MONEY && (!both || mobileAmount > 0) && (toPay === 0 || (paidBy === 'cash' ? cashGiven !== '' && (difference >= 0 || isClient) : partReady));
  const cashEntered = paidBy === 'cash' && cashGiven !== '';
  const partEntered = partTyped && partSent !== '';
  // The way they paid, in words: "Cash", "Zaad".
  const methodName = tWord(methodInfo(paidBy)?.label ?? '');
  const mobileName = tWord(methodInfo(mobileBy)?.label ?? '');

  // Words on the Confirm button.
  let confirmLabel = rateReady ? t('Confirm payment · {money}', { money: both ? formatMoney(leftToPay) : show(due) }) : t('Confirm payment');
  if ((cashEntered || partEntered) && isClient && difference < 0) confirmLabel = t('Confirm · You demand {money}', { money: show(-difference) });
  if (cashEntered && isClient && difference > 0 && keepExtra)
    confirmLabel = t('Confirm · Client demands {money}', { money: show(difference) });

  async function saveNewClient() {
    if (newName.trim() === '') return;
    await addingSave.run(async () => {
      const found = same ? '' : await sameClient(newName, newPhone);
      setSame(found);
      // Busy for a moment: a double tap must not go past the question.
      if (found) return void (await new Promise((done) => setTimeout(done, 600)));
      const id = await addCustomer(newName.trim(), newPhone.trim());
      setCustomerId(id); // Select the new client straight away.
      setAddingClient(false);
      setNewName('');
      setNewPhone('');
      setSearch('');
    });
  }

  function confirm() {
    void saving.run(saveSaleNow);
  }

  async function saveSaleNow() {
    // Save a rate the owner typed or changed, for the next sales too.
    const changed = Object.fromEntries(rateCodes.filter((c) => rates[c] !== ratesPerDollar()[c]).map((c) => [c, rates[c]]));
    if (isOwner && Object.keys(changed).length > 0) {
      setRatesPerDollar(changed);
      void saveRates(changed);
    }
    // Both ways, but no cash came: a client who paid part by phone, the rest is on credit.
    const noCash = both && givenMain === 0;
    await onConfirm({
      customerId: buyer === 'client' ? customerId : null,
      paidBy: noCash ? mobileBy! : paidBy,
      cashGiven: noCash ? mobileAmount : paidBy === 'cash' || partTyped ? givenMain : null,
      mobileBy: both && !noCash ? mobileBy : null,
      mobileAmount: both && !noCash ? mobileAmount : 0,
      clientCredit,
      keepExtra,
      paidCurrency: foreign && !noCash ? payCur : null,
      paidAmount: foreign && !noCash ? given : null,
      paidChange: foreign && paidBy === 'cash' && difference > 0 && !(isClient && keepExtra) ? difference : null,
      // "1 of the shop's money = this many of the other": $1 = 8,500 Sh.SL.
      // Worked out from the rates, not by changing 1 of the money: Sh.So 1 is $0.00.
      paidRate: foreign && !noCash ? (payCur === 'USD' ? 1 : rates[payCur]) / (main === 'USD' ? 1 : rates[main]) : null,
      receipt: choices.includes(receipt) ? receipt : 'none',
    });
  }

  // Which money they pay in (only when the shop takes other money too).
  const whichMoney = others.length > 0 && (
      <>
        <h3>{both ? t('Cash in which money?') : t('Pays in which money?')}</h3>
        <div className="segmented cur">
          {[main, ...others].map((c) => (
            <button key={c} className={payCur === c ? 'active' : ''} onClick={() => pickCurrency(c)}>
              <MoneySign code={c} /> {c === 'USD' ? t('Dollar') : currencySign(c)}
            </button>
          ))}
        </div>
        {foreign && (
          <>
            {isOwner && rateReady && !editingRate ? (
              <p className="hint">
                {t("Today's rate")}: $1 = {rateCodes.map((c) => `${(rates[c] ?? 0).toLocaleString('en-US')} ${currencySign(c)}`).join(', ')}{' '}
                <button type="button" className="link-button inline" onClick={() => setEditingRate(true)}>
                  {t('Change')}
                </button>
              </p>
            ) : isOwner ? (
              rateCodes.map((code) => (
                <div className="rate-row" key={code}>
                  <span>{t("Today's rate")}: $1 =</span>
                  <input
                    inputMode="decimal"
                    value={typedRates[code] ?? (ratesPerDollar()[code] ? String(ratesPerDollar()[code]) : '')}
                    placeholder={t('today’s rate')}
                    onChange={(e) => setTypedRates({ ...typedRates, [code]: e.target.value.replace(/[^\d.,]/g, '') })}
                  />
                  <MoneySign code={code} size={18} />
                </div>
              ))
            ) : (
              <p className="hint">
                {rateReady
                  ? t("Today's rate: $1 = {rate}. Change it in More.", {
                      rate: rateCodes.map((c) => `${(rates[c] ?? 0).toLocaleString('en-US')} ${currencySign(c)}`).join(', '),
                    })
                  : t('Ask the owner to type today’s rate first.')}
              </p>
            )}
            {rateReady ? (
              <div className="change-box">
                <span className="small">{formatMoney(toPay)} =</span>
                <strong>
                  <Money amount={due} code={payCur} size={24} />
                </strong>
              </div>
            ) : (
              isOwner && <p className="form-warning">{t('Type today’s rate to work out the amount.')}</p>
            )}
          </>
        )}
      </>
    );

  return (
    <div className="sheet-backdrop" onClick={onBack}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{t('Checkout')}</h2>
          <button className="link-button" onClick={onBack}>
            {backLabel ?? t('Back to cart')}
          </button>
        </div>
        <div className="checkout-total">
          <Money amount={total} size={28} />
        </div>

        {/* ---- 1. Who is buying ---- */}
        <h3>{t('Who is buying?')}</h3>
        <div className="segmented">
          <button className={buyer === 'walkin' ? 'active' : ''} onClick={() => setBuyer('walkin')}>
            🚶 {t('Walk-in')}
          </button>
          <button className={buyer === 'client' ? 'active' : ''} onClick={() => setBuyer('client')}>
            👤 {t('Client')}
          </button>
        </div>

        {buyer === 'client' && !addingClient && (
          <div className="client-picker">
            <input
              type="search"
              placeholder={t('Search name or phone')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {shownClients.map((c) => (
              <button
                key={c.id}
                className={c.id === customerId ? 'client-row selected' : 'client-row'}
                onClick={() => setCustomerId(c.id)}
              >
                <strong>{c.name}</strong>
                <span>{c.phone}</span>
              </button>
            ))}
            <button className="link-button" onClick={() => setAddingClient(true)}>
              + {t('Add new client')}
            </button>
          </div>
        )}

        {buyer === 'client' && addingClient && (
          <div className="client-picker">
            <input placeholder={t('Client name')} value={newName} onChange={(e) => { setNewName(e.target.value); setSame(''); }} autoFocus />
            <input
              placeholder={t('Phone (optional)')}
              inputMode="tel"
              value={newPhone}
              onChange={(e) => { setNewPhone(e.target.value); setSame(''); }}
            />
            {same && <p className="form-warning">{t('You already have this client: {who}. Save again only if this is someone else.', { who: same })}</p>}
            <div className="count-row">
              <button className="link-button" onClick={() => setAddingClient(false)}>
                {t('Cancel')}
              </button>
              <button className="secondary-button" disabled={newName.trim() === '' || addingSave.busy} onClick={saveNewClient}>
                {t('Save client')}
              </button>
            </div>
          </div>
        )}

        {isClient && balance > 0 && (
          <p className="sheet-note">{t('You already demand {money} from this client.', { money: formatMoney(balance) })}</p>
        )}
        {isClient && clientCredit > 0 && (
          <div className="change-box demand">
            <span>{t("Client's money used")}</span>
            <strong>−{formatMoney(clientCredit)}</strong>
          </div>
        )}
        {clientCredit > 0 && <p className="sheet-note">{t('Left to pay now: {money}', { money: formatMoney(leftToPay) })}</p>}

        {/* ---- 2. Which money. Paid both ways: it is asked below, for the cash part. ---- */}
        {!both && whichMoney}

        {/* ---- 3. How are they paying ---- */}
        <h3>{t('How are they paying?')}</h3>
        <PayMethodPicker
          value={both ? '' : paidBy}
          onPick={(m) => {
            setOneWay(m);
            setTogether(false);
          }}
        />
        {phoneWays.length > 0 && leftToPay > 0 && (
          <button type="button" className={`pay-method together ${both ? 'active' : ''}`} onClick={() => setTogether(true)}>
            <span>💵 + 📱</span>
            {t('Cash and mobile money together')}
          </button>
        )}

        {/* ---- 3b. Both: what came by phone first, then the cash ---- */}
        {both && (
          <>
            {phoneWays.length > 1 && (
              <>
                <h3>{t('Which mobile money?')}</h3>
                {phoneWays.length === 2 ? (
                  <div className="segmented">
                    {phoneWays.map((m) => (
                      <button key={m.id} className={mobileBy === m.id ? 'active' : ''} onClick={() => setPhoneWay(m.id)}>
                        {m.icon} {tWord(m.label)}
                      </button>
                    ))}
                  </div>
                ) : (
                  <PayMethodPicker value={mobileBy} onPick={setPhoneWay} noCash />
                )}
              </>
            )}
            <h3>{t('How much came by {method}?', { method: mobileName })}</h3>
            <label className="cash-display part-sent">
              <small>{t('Amount they sent')}</small>
              <input
                inputMode={decimalsOf(main) ? 'decimal' : 'numeric'}
                placeholder="0"
                value={mobileSent}
                onChange={(e) => setMobileSent(typedMoney(e.target.value, main))}
                autoFocus
              />
            </label>
            <p className="hint">{t('Check the {method} message on your phone, then type what came.', { method: mobileName })}</p>
            {mobileTooMuch ? (
              <p className="form-warning">{t('That is the whole bill. Choose only {method}.', { method: mobileName })}</p>
            ) : (
              mobileAmount > 0 && (
                <div className="change-box">
                  <span>{t('Left to pay in cash')}</span>
                  <strong>
                    <Money amount={toPay} size={22} />
                  </strong>
                </div>
              )
            )}
            {mobileAmount > 0 && whichMoney}
          </>
        )}

        {/* ---- 4. Phone money: the whole amount, or only part (the rest goes in the book) ---- */}
        {paidBy !== 'cash' && rateReady && toPay > 0 && (
          <>
            <h3>{t('How much came by {method}?', { method: methodName })}</h3>
            <div className="segmented">
              <button className={!partOnly ? 'active' : ''} onClick={() => setPartOnly(false)}>
                {t('All {money}', { money: show(due) })}
              </button>
              <button className={partOnly ? 'active' : ''} onClick={() => setPartOnly(true)}>
                {t('Only part')}
              </button>
            </div>
            {partOnly && (
              <>
                <label className="cash-display part-sent">
                  <small>{t('Amount they sent')}</small>
                  <input
                    inputMode={decimalsOf(payCur) ? 'decimal' : 'numeric'}
                    placeholder="0"
                    value={partSent}
                    onChange={(e) => setPartSent(typedMoney(e.target.value, payCur))}
                    autoFocus
                  />
                </label>
                <p className="hint">{t('Check the {method} message on your phone, then type what came.', { method: methodName })}</p>
                {partEntered && difference >= 0 && <p className="form-warning">{t('That is the whole bill. Choose All.')}</p>}
              </>
            )}
          </>
        )}

        {/* ---- 4. Cash given and change (cash only) ---- */}
        {cashShown && (
          <>
            <h3>{t('Cash given')}</h3>
            <div className="cash-display" aria-live="polite">
              <small>{t('Tap the amount the buyer handed you')}</small>
              <strong>
                <Money amount={given} code={payCur} size={24} />
              </strong>
            </div>
            <div className="quick-cash">
              {quickAmounts.map((n, i) => (
                <button key={i} disabled={i === 0 && !balanceReady} onClick={() => setCashGiven(String(n / scale))}>
                  {i === 0 ? t('Exact') : (n / scale).toLocaleString('en-US')}
                </button>
              ))}
            </div>
            {/* All on credit: without it, only typing 0 let the sale be saved. */}
            {isClient && toPay > 0 && !both && (
              <button className="secondary-button all-credit" onClick={() => setCashGiven('0')}>
                {t('Pays nothing now, all on credit')}
              </button>
            )}
            <div className="keypad">
              {keys.map((k) => (
                <button key={k} onClick={() => pressKey(k)} aria-label={k === '⌫' ? t('Delete last number') : k}>
                  {k}
                </button>
              ))}
            </div>

            {/* Paid extra. Walk-in: give change. Client: keep it in the book, or give change. */}
            {cashEntered && difference > 0 && isClient && (
              <div className="segmented extra-choice">
                <button className={keepExtra ? 'active' : ''} onClick={() => setKeepExtra(true)}>
                  {t('Keep in book')}
                </button>
                <button className={!keepExtra ? 'active' : ''} onClick={() => setKeepExtra(false)}>
                  {t('Give change')}
                </button>
              </div>
            )}
            {both && cashEntered && difference >= 0 ? (
              // Both ways: what came by each, and what is over.
              <div className="paid-split">
                <div className="paid-now">
                  <span>{mobileName}</span>
                  <strong>
                    <Money amount={mobileAmount} size={20} />
                  </strong>
                </div>
                <div className="paid-now">
                  <span>{methodName}</span>
                  <strong>
                    <Money amount={given} code={payCur} size={20} />
                  </strong>
                </div>
                <div className={isClient && keepExtra && difference > 0 ? 'still-owed c-neg' : 'still-owed'}>
                  <span>{isClient && keepExtra && difference > 0 ? t('Client demands') : t('Change to give')}</span>
                  <strong>
                    <Money amount={difference} code={payCur} size={20} />
                  </strong>
                </div>
              </div>
            ) : cashEntered && difference > 0 && isClient && keepExtra ? (
              <div className="change-box demand">
                <span>{t('Client demands')}</span>
                <strong>
                  <Money amount={difference} code={payCur} size={22} />
                </strong>
              </div>
            ) : (
              cashEntered &&
              difference >= 0 && (
                <div className="change-box">
                  <span>{t('Change to give')}</span>
                  <strong>
                  <Money amount={difference} code={payCur} size={22} />
                </strong>
                </div>
              )
            )}

            {/* Paid less. Walk-in: not allowed. (A client: the box below.) */}
            {cashEntered && difference < 0 && !isClient && (
              <>
                <div className="change-box short">
                  <span>{t('Still short')}</span>
                  <strong>
                    <Money amount={-difference} code={payCur} size={22} />
                  </strong>
                </div>
                <p className="sheet-note">{t('Choose a client to demand the rest later.')}</p>
              </>
            )}
          </>
        )}

        {partEntered && difference < 0 && !isClient && (
          <p className="form-warning">{t('Choose a client to demand the rest later.')}</p>
        )}

        {/* A client paid only part: what came now, and what you demand from them. */}
        {(cashEntered || partEntered) && difference < 0 && isClient && (
          <>
            <div className="paid-split">
              {both && (
                <div className="paid-now">
                  <span>{t('Paid now · {method}', { method: mobileName })}</span>
                  <strong>
                    <Money amount={mobileAmount} size={20} />
                  </strong>
                </div>
              )}
              <div className="paid-now">
                <span>{t('Paid now · {method}', { method: methodName })}</span>
                <strong>
                  <Money amount={given} code={payCur} size={20} />
                </strong>
              </div>
              <div className="still-owed">
                <span>{t('You demand')}</span>
                <strong>
                  <Money amount={-difference} code={payCur} size={20} />
                </strong>
              </div>
            </div>
            <p className="hint">{t('Saved in the client’s book with the date and time.')}</p>
          </>
        )}

        {/* ---- 5. Receipt (only when switched on in More → Receipts) ---- */}
        {choices.length > 0 && (
          <>
            <h3>🧾 {t('Receipt?')}</h3>
            <div className="segmented receipt-choice">
              {choices.map((c) => (
                <button key={c} className={receipt === c ? 'active' : ''} onClick={() => setReceipt(c)}>
                  {c === 'none' ? t('No receipt') : c === 'print' ? `🖨️ ${t('Print')}` : `💬 ${t('WhatsApp')}`}
                </button>
              ))}
            </div>
          </>
        )}

        {buyer === 'client' && addingClient && paymentReady && <p className="form-warning">{t('Save the new client first (above).')}</p>}
        <button className="primary-button" disabled={!buyerReady || !paymentReady || saving.busy} onClick={confirm}>
          {saving.busy ? t('Saving…') : confirmLabel}
        </button>
        {receipt === 'print' && choices.includes('print') && (
          <p className="sheet-note center">{t('The receipt prints as soon as you confirm.')}</p>
        )}
      </div>
    </div>
  );
}
