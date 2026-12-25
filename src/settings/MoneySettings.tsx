import { useEffect, useState } from 'react';
import { showIt } from '../lib/showIt';
import { useQuery } from '@powersync/react';
import type { Shop } from '../db/schema';
import { shopId } from '../db/database';
import { CURRENCIES, CURRENCY_INFO, convert, formatMoney, moneyNumber } from '../lib/money';
import { ALL_PAYMENT_METHODS, payMethods } from '../lib/payments';
import { COUNTRIES, OTHER, countryById, countryOfShop } from '../lib/countries';
import { readJson } from '../lib/shopMoney';
import { isUpToDate } from '../sync/account';
import { fixPricesFromMoney, saveMoneySettings } from './settingsActions';
import { Flag, MoneySign } from '../components/MoneySign';
import { t, tWord } from '../i18n/i18n';
import { useBusy } from '../lib/useBusy';

// The money's name in the phone's language: "US dollar" / "Doolarka Mareykanka".
const moneyName = (code: string) => tWord(CURRENCY_INFO[code]?.name ?? code);
// The country's name in the phone's language.
export const countryName = (id: string) => (id === OTHER ? t('Other country') : tWord(countryById(id)?.name ?? id));

// The list of countries, with their flag and money. Used here and when making a shop.
export function CountryList({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  return (
    <div className="country-list">
      {COUNTRIES.map((c) => (
        <button type="button" key={c.id} className={value === c.id ? 'active' : ''} onClick={() => onPick(c.id)}>
          <Flag country={c.id} size={22} />
          <span>
            <b>{countryName(c.id)}</b>
            <small>{[c.currency, ...c.extras].map((m) => (m === 'USD' ? '$' : m)).join(' + ')}</small>
          </span>
        </button>
      ))}
      <button type="button" className={value === OTHER ? 'active' : ''} onClick={() => onPick(OTHER)}>
        <span className="flag-other">🌍</span>
        <span>
          <b>{t('Other country')}</b>
          <small>{t('choose the money yourself')}</small>
        </span>
      </button>
    </div>
  );
}

// "[flag] US dollar · 6 ways to pay": the closed row in More.
export function MoneySummary() {
  const { data } = useQuery<Shop>('SELECT * FROM shops ORDER BY id = ? DESC LIMIT 1', [shopId()]);
  const shop = data[0];
  if (!shop) return <>…</>;
  return (
    <span className="money-summary">
      <MoneySign code={shop.currency ?? 'UGX'} size={16} /> {moneyName(shop.currency ?? 'UGX')} ·{' '}
      {t('{n} ways to pay', { n: payMethods().length })}
    </span>
  );
}

// More → Money and payments: the country, the main money, other money taken
// at today's rate, and which ways to pay show at checkout.
export function MoneySettings() {
  const { data: shops } = useQuery<Shop>('SELECT * FROM shops ORDER BY id = ? DESC LIMIT 1', [shopId()]);
  const shop = shops[0];
  const [country, setCountry] = useState('UG');
  const [currency, setCurrency] = useState('UGX');
  const [extras, setExtras] = useState<string[]>([]);
  const [rates, setRates] = useState<Record<string, string>>({});
  const [methods, setMethods] = useState<string[]>([]);
  const [choosingCountry, setChoosingCountry] = useState(false);
  const [choosingMoney, setChoosingMoney] = useState(false);
  const [saved, setSaved] = useState(false);
  const [notYet, setNotYet] = useState(false); // this phone is not up to date
  // Changing the main money: change the prices at today's rate (true), or keep the numbers.
  const [convertPrices, setConvertPrices] = useState(true);

  // Fill the boxes once the shop row has loaded.
  useEffect(() => {
    if (!shop) return;
    setCountry(countryOfShop(shop));
    setCurrency(shop.currency ?? 'UGX');
    // Somalia and Somaliland always take both $ and the local shilling.
    const c = countryById(countryOfShop(shop));
    const pair = c && c.extras.length > 0 ? [c.currency, ...c.extras] : [];
    setExtras([...new Set([...readJson<string[]>(shop.extra_currencies, []), ...pair])]);
    const r = readJson<Record<string, number>>(shop.rates, {});
    setRates(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v)])));
    setMethods(payMethods().map((m) => m.id));
  }, [shop?.id]);

  // Picking a country fills in its money and usual ways to pay.
  function pickCountry(id: string) {
    setCountry(id);
    setChoosingCountry(false);
    const c = countryById(id);
    if (!c) return;
    setCurrency(c.currency);
    setExtras(c.extras);
    setMethods(c.methods);
  }

  const toggleExtra = (code: string) => setExtras((list) => (list.includes(code) ? list.filter((c) => c !== code) : [...list, code]));
  const toggleMethod = (id: string) =>
    setMethods((list) => (id === 'cash' ? list : list.includes(id) ? list.filter((m) => m !== id) : [...list, id]));

  // A rate is needed for every money (other than the dollar) that is used
  // together with another: "$1 = 8,500 Sh.SL". With only one money, none is needed.
  const usedExtras = extras.filter((c) => c !== currency);
  const needRate = usedExtras.length > 0 ? [currency, ...usedExtras].filter((c) => c !== 'USD') : [];

  // When the main money changes, prices can be changed at today's rate:
  // 5,500 UGX at $1 = 3,700 becomes $1.49. That needs the rate of the old money too.
  const oldCurrency = shop?.currency ?? 'UGX';
  const changingMoney = currency !== oldCurrency;
  const convertRateCodes = changingMoney ? [oldCurrency, currency].filter((c) => c !== 'USD' && !needRate.includes(c)) : [];
  const typedRate = (code: string) => Number(String(rates[code] ?? '').replace(/,/g, ''));
  const rateOf = (code: string) => (code === 'USD' ? 1 : typedRate(code));
  const canConvert = changingMoney && rateOf(oldCurrency) > 0 && rateOf(currency) > 0;
  const perDollarTyped = Object.fromEntries([oldCurrency, currency].filter((c) => c !== 'USD').map((c) => [c, typedRate(c)]));
  const { data: sample } = useQuery<{ name: string; price: number }>('SELECT name, price FROM products WHERE archived_at IS NULL AND price > 0 ORDER BY name LIMIT 1');

  // Changing the money changes every saved amount: it must run once only.
  const saving = useBusy();
  const save = () => saving.run(saveNow);
  async function saveNow() {
    const wait = changingMoney && !(await isUpToDate());
    setNotYet(wait);
    if (wait) return;
    const cleanRates: Record<string, number> = {};
    for (const code of [...needRate, ...convertRateCodes]) {
      const n = Number(String(rates[code] ?? '').replace(/,/g, ''));
      if (n > 0) cleanRates[code] = n;
    }
    await saveMoneySettings({
      country,
      currency,
      extras: usedExtras,
      rates: cleanRates,
      methods,
      convertFrom: changingMoney && convertPrices && canConvert ? { code: oldCurrency, perDollar: perDollarTyped } : undefined,
    });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  // Not before the shop is read: a country picked sooner would be put back.
  if (!shop) return null;
  return (
    <div className="card form settings-card">
      <b className="lbl">{t('Country')}</b>
      <button type="button" className="pick-row" onClick={() => setChoosingCountry(!choosingCountry)}>
        {country === OTHER ? <span className="flag-other">🌍</span> : <Flag country={country} size={20} />}
        <b>{countryName(country)}</b>
        <em>{t('Change')} ›</em>
      </button>
      {choosingCountry && (
        <div ref={showIt}>
          <p className="sheet-note">{t('This picks your money and ways to pay. You can still change them after.')}</p>
          <CountryList value={country} onPick={pickCountry} />
        </div>
      )}

      <b className="lbl">{t('Shop prices are in')}</b>
      <button type="button" className="pick-row" onClick={() => setChoosingMoney(!choosingMoney)}>
        <MoneySign code={currency} size={20} />
        <b>
          {moneyName(currency)} ({currency === 'USD' ? '$' : currency})
        </b>
        <em>›</em>
      </button>
      {choosingMoney && (
        <div className="radio-list" ref={showIt}>
          {CURRENCIES.map((c) => (
            <button
              type="button"
              key={c}
              className={currency === c ? 'active' : ''}
              onClick={() => {
                // Somalia: going from $ to Sh.So keeps $ as the other money (and back).
                const pair = countryById(country)?.extras.length ? [countryById(country)!.currency, ...countryById(country)!.extras] : [];
                if (pair.includes(c) && pair.includes(currency)) setExtras((list) => [...new Set([...list, currency])]);
                setCurrency(c);
                setChoosingMoney(false);
              }}
            >
              <i />
              <MoneySign code={c} size={18} /> {moneyName(c)}
            </button>
          ))}
        </div>
      )}
      {!changingMoney && <FixPrices currency={currency} savedRates={rates} />}
      {changingMoney && (
        <>
          <div className="segmented">
            <button type="button" className={convertPrices ? 'active' : ''} onClick={() => setConvertPrices(true)}>
              {t('Change prices at the rate')}
            </button>
            <button type="button" className={!convertPrices ? 'active' : ''} onClick={() => setConvertPrices(false)}>
              {t('Keep the same numbers')}
            </button>
          </div>
          {convertPrices &&
            convertRateCodes.map((code) => (
              <div className="rate-row" key={code}>
                <span>$1 =</span>
                <MoneySign code={code} size={20} />
                <input
                  inputMode="decimal"
                  value={rates[code] ?? ''}
                  placeholder={t('today’s rate')}
                  onChange={(e) => setRates({ ...rates, [code]: e.target.value.replace(/[^\d.,]/g, '') })}
                />
              </div>
            ))}
          {convertPrices && canConvert && sample[0] && (
            <p className="sheet-note">
              {t('Example: {name} {old} becomes {new}.', {
                name: sample[0].name,
                old: formatMoney(sample[0].price, oldCurrency),
                new: formatMoney(convert(sample[0].price, oldCurrency, currency, perDollarTyped), currency),
              })}
            </p>
          )}
          {convertPrices && !canConvert && <p className="form-warning">{t('Type the rate to change the prices.')}</p>}
          {!convertPrices && <p className="form-warning">{t('Prices stay the same numbers in the new money.')}</p>}
          <p className="sheet-note">{t('Old sales, the credit book and expenses change the same way, so reports stay right.')}</p>
        </>
      )}

      <b className="lbl">{t('Also take other money (at today’s rate)')}</b>
      <div className="check-list">
        {CURRENCIES.filter((c) => c !== currency).map((c) => (
          <label key={c} className={usedExtras.includes(c) ? 'on' : ''}>
            <input type="checkbox" checked={usedExtras.includes(c)} onChange={() => toggleExtra(c)} />
            <MoneySign code={c} size={16} /> {moneyName(c)}
          </label>
        ))}
      </div>
      {needRate.map((code) => (
        <div className="rate-row" key={code}>
          <span>$1 =</span>
          <MoneySign code={code} size={20} />
          <input
            inputMode="decimal"
            value={rates[code] ?? ''}
            placeholder={t('today’s rate')}
            onChange={(e) => setRates({ ...rates, [code]: e.target.value.replace(/[^\d.,]/g, '') })}
          />
        </div>
      ))}
      {needRate.length > 0 && <p className="sheet-note">{t('Change the rate any day. Old sales keep the rate of their day.')}</p>}

      <b className="lbl">{t('Ways to pay at checkout')}</b>
      {ALL_PAYMENT_METHODS.map((m) => {
        const on = methods.includes(m.id);
        return (
          <button type="button" key={m.id} className={on ? 'toggle-row' : 'toggle-row off'} onClick={() => toggleMethod(m.id)}>
            <span>
              {m.icon} {tWord(m.label)}
            </span>
            <span className={on ? 'switch on' : 'switch'} />
          </button>
        );
      })}
      <p className="sheet-note">{t('Turn off what your shop does not take. Cash is always on.')}</p>

      {notYet && <NotYet />}
      <button type="button" className="secondary-button" onClick={save} disabled={(changingMoney && convertPrices && !canConvert) || saving.busy}>
        {saved ? t('Saved ✓') : t('Save')}
      </button>
    </div>
  );
}

// Every amount changes at once, so all of them must be on this phone first.
const NotYet = () => (
  <p className="form-warning">{t('This changes every amount, so this phone must be up to date first. Connect to the internet, wait a moment and try again.')}</p>
);

// "Prices are still in another money?" For a shop whose prices kept their old
// numbers (5,500 shown as $5,500.00 that is really 5,500 UGX): changes every
// price, and the old sales, from that money to the shop's money at the rate.
export function FixPrices({
  currency,
  savedRates,
  initialFrom = '',
  startOpen = false,
  onClose,
}: {
  currency: string;
  savedRates: Record<string, string>;
  initialFrom?: string; // the money the numbers are most likely in (filled in)
  startOpen?: boolean; // open straight away (the banner on Sell)
  onClose?: (changed: boolean) => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const [from, setFrom] = useState(initialFrom);
  const [rates, setRates] = useState<Record<string, string>>({});
  const [done, setDone] = useState(false);
  const [notYet, setNotYet] = useState(false);
  const { data: sample } = useQuery<{ name: string; price: number }>(
    'SELECT name, price FROM products WHERE archived_at IS NULL AND price > 0 ORDER BY price DESC LIMIT 1',
  );
  const rateText = (code: string) => rates[code] ?? savedRates[code] ?? '';
  const rateOf = (code: string) => (code === 'USD' ? 1 : Number(rateText(code).replace(/,/g, '')));
  const codes = [from, currency].filter((c) => c && c !== 'USD');
  const ready = from !== '' && rateOf(from) > 0 && rateOf(currency) > 0;
  const factor = ready ? rateOf(currency) / rateOf(from) : 0;

  // Every price and old sale is multiplied: a double tap must not do it twice.
  const fixing = useBusy();
  const fix = () =>
    fixing.run(async () => {
      if (!ready) return;
      const wait = !(await isUpToDate());
      setNotYet(wait);
      if (wait) return;
      await fixPricesFromMoney(from, Object.fromEntries(codes.map((c) => [c, rateOf(c)])));
      setDone(true);
      setOpen(false);
      onClose?.(true);
    });

  if (!open)
    return (
      <>
        {done && <p className="good-text">{t('Prices changed ✓')}</p>}
        <button type="button" className="link-button" onClick={() => setOpen(true)}>
          {t('Prices still in another money? Fix them')}
        </button>
      </>
    );
  return (
    <div className="fix-prices" ref={showIt}>
      <p className="sheet-note">{t('Use this if prices show the old numbers, like $5,500.00 for bread. Which money are those numbers really in?')}</p>
      <select value={from} onChange={(e) => setFrom(e.target.value)}>
        <option value="">{t('Choose')}</option>
        {CURRENCIES.filter((c) => c !== currency).map((c) => (
          <option key={c} value={c}>
            {moneyName(c)} ({c === 'USD' ? '$' : c})
          </option>
        ))}
      </select>
      {codes.map((code) => (
        <div className="rate-row" key={code}>
          <span>$1 =</span>
          <MoneySign code={code} size={20} />
          <input
            inputMode="decimal"
            value={rateText(code)}
            placeholder={t('today’s rate')}
            onChange={(e) => setRates({ ...rates, [code]: e.target.value.replace(/[^\d.,]/g, '') })}
          />
        </div>
      ))}
      {ready && sample[0] && (
        <p className="sheet-note">
          {t('Example: {name} {old} becomes {new}.', {
            name: sample[0].name,
            old: `${moneyNumber(sample[0].price).replace(/\.00$/, '')} ${from === 'USD' ? '$' : from}`,
            new: formatMoney(Math.round(sample[0].price * factor), currency),
          })}
        </p>
      )}
      <p className="sheet-note">{t('Old sales, the credit book and expenses change the same way, so reports stay right.')}</p>
      {notYet && <NotYet />}
      <div className="count-row">
        <button
          type="button"
          className="link-button"
          onClick={() => {
            setOpen(false);
            onClose?.(false);
          }}
        >
          {t('Cancel')}
        </button>
        <button type="button" className="secondary-button" disabled={!ready || fixing.busy} onClick={fix}>
          {t('Change all prices')}
        </button>
      </div>
    </div>
  );
}
