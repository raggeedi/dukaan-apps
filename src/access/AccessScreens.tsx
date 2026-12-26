import { useEffect, useState } from 'react';
import {
  checkAccessAgain,
  currentEmail,
  logIn,
  logOutWhileWaiting,
  sendPasswordEmail,
  setNewPassword,
  forgetLogoutNote,
  logoutNote as savedLogoutNote,
  AccountExists,
} from '../sync/account';
import { linkError } from '../sync/supabase';
import { clock, formatDay, formatDayYear } from '../lib/dates';
import { REMIND_DAYS, isAdmin, rightTimeIfWrong, type Access } from './access';
import { PAY_NUMBER, whatsAppLink } from './renewInfo';
import { errorText, t, tn } from '../i18n/i18n';
import { LanguagePicker } from '../i18n/LanguagePicker';
import { Copyright, Wordmark } from '../components/Wordmark';
import type { BusinessType } from '../restaurant/restaurantActions';
import shopPhoto from '../assets/general-shop.jpg';
import restaurantPhoto from '../assets/restaurant.jpg';
import { SellsPicker } from '../meat/StartList';
import type { Sells } from '../lib/meat';
import { COUNTRIES } from '../lib/countries';
import { countryName } from '../settings/MoneySettings';

// The kinds of business a new account can pick. Supermarket is coming later.
const BUSINESS_TYPES = [
  { id: 'shop', icon: <img src={shopPhoto} alt="" />, name: 'Shop', text: 'Sell from shelves. Stock, credit, barcode.' },
  { id: 'restaurant', icon: <img src={restaurantPhoto} alt="" />, name: 'Restaurant', text: 'Menu, food by ¼, ½ or ¾ plate, credit and daily profit.' },
  { id: 'supermarket', icon: '🏬', name: 'Supermarket', text: 'Several tills and printers.' },
] as const;

// The screens a shop sees when it may not use the app (yet):
// Welcome (not logged in), Waiting for approval, and Month ended.
// Plus the reminder shown on the Sell screen in the last days of the month.

// ---------- 1. First time opening the app ----------
export function WelcomeScreen() {
  // The phone logged itself out (the owner removed this worker): say why.
  const [logoutNote] = useState(savedLogoutNote);
  const [mode, setMode] = useState<'new' | 'login'>(linkError || logoutNote ? 'login' : 'new');
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  // Shop or restaurant: decides which screens the app shows.
  const [businessType, setBusinessType] = useState<BusinessType>('shop');
  // Meat or many things: a meat shop starts with a ready list (not answered = asked later).
  const [sells, setSells] = useState<Sells>();
  // Where the shop is: sets its money and ways to pay (Uganda first, as before).
  const [country, setCountry] = useState('UG');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  // An old "new password" link opens the app with an error: say so.
  const [message, setMessage] = useState(
    !linkError ? logoutNote : `${/expired|invalid/i.test(linkError) ? t('This link has expired.') : `${linkError}.`} ${t('Tap "Forgot password?" again.')}`,
  );
  const [good, setGood] = useState(false); // the message is good news, not an error

  async function submit(newAccount: boolean, withShop: boolean) {
    forgetLogoutNote(); // shown until they log in again
    setBusy(true);
    setMessage('');
    setGood(false);
    try {
      const shop = withShop ? { name: shopName.trim(), phone: phone.trim(), businessType, country, sells } : undefined;
      const result = await logIn(email.trim(), password, newAccount, shop);
      if (result === 'check-email' || result === 'check-email-again') {
        if (result === 'check-email') setMessage(`✅ ${t('Account made. Open the email we sent you, tap the link, then log in here.')}`);
        else {
          setMessage(`📧 ${t('This email was used before, but not confirmed. Open the new email we sent you and tap the link. Then log in with the first password you chose.')}`);
          setPassword('');
        }
        setGood(true);
        setMode('login');
      } else {
        location.reload(); // start again, linked to the online shop
      }
    } catch (error) {
      if (error instanceof AccountExists) {
        // On to Log in, with the email filled in and the password empty.
        setMode('login');
        setPassword('');
        setMessage(t('This email already has an account. Log in with the password you chose before, or tap "Forgot password?".'));
      } else if (!newAccount && (error as Error).message === 'Invalid login credentials') {
        // Workers typed the PIN the owner gave them, or never made a login.
        setMessage(`${t('Wrong email or password.')} ${t('Worker, first time on your own phone? Choose a new password, then tap “Make your login” below.')}`);
      } else setMessage(errorText((error as Error).message));
    }
    setBusy(false);
  }

  // A worker's first time: never a silent grey button, say what is missing.
  function makeWorkerLogin() {
    if (loginReady) return submit(true, false);
    setGood(false);
    setMessage(t('Type the email your shop owner added, and a new password of 6 or more letters or numbers.'));
  }

  async function forgot() {
    setBusy(true);
    setMessage('');
    try {
      await sendPasswordEmail(email.trim());
      setMessage(`📧 ${t('We sent you an email. Open it and tap the link to set a new password. Check Spam too.')}`);
      setGood(true);
    } catch (error) {
      setMessage(errorText((error as Error).message));
      setGood(false);
    }
    setBusy(false);
  }

  const loginReady = email.includes('@') && password.length >= 6;
  // Too short for a password, and only numbers: the PIN from the owner.
  const looksLikePin = mode === 'login' && /^\d{4,5}$/.test(password);
  // What is still missing for a new account: the grey button says it.
  const missing =
    shopName.trim() === ''
      ? businessType === 'restaurant'
        ? t('Write the restaurant name')
        : t('Write the shop name')
      : phone.trim().length < 7
        ? t('Write your phone number')
        : !email.includes('@')
          ? t('Write your email')
          : password.length < 6
            ? t('Choose a password of 6 or more')
            : '';

  return (
    <div className="screen">
      <header className="sell-header brand-header">
        {/* The app's own icon and name at the top of the login screen. */}
        <img className="brand-icon" src="/icon-192.png" alt="" />
        <Wordmark onDark tagline={false} />
        <p>{mode === 'new' ? t('Welcome! Make an account for your shop.') : t('Welcome back! Log in to your shop.')}</p>
      </header>
      <div className="report">
        <LanguagePicker />
        <div className="card settings-card form">
          <strong className="login-title">
            {mode === 'new' ? (businessType === 'restaurant' ? t('Create your restaurant') : t('Create your shop')) : t('Log in')}
          </strong>
          {mode === 'new' && (
            <>
              <p className="sheet-note">{t('What kind of business is it?')}</p>
              <div className="business-types">
                {BUSINESS_TYPES.map((b) => {
                  const soon = b.id === 'supermarket';
                  return (
                    <button
                      key={b.id}
                      type="button"
                      disabled={soon}
                      className={`business-type${businessType === b.id ? ' active' : ''}${soon ? ' soon' : ''}`}
                      onClick={() => !soon && setBusinessType(b.id)}
                    >
                      <span className="business-icon">{b.icon}</span>
                      <span className="business-text">
                        <strong>{t(b.name)}</strong>
                        <small>{t(b.text)}</small>
                      </span>
                      {soon && <span className="soon-tag">{t('Soon')}</span>}
                    </button>
                  );
                })}
              </div>
              {businessType === 'shop' && (
                <>
                  <p className="sheet-note">{t('What do you sell?')}</p>
                  <SellsPicker value={sells} onPick={setSells} />
                </>
              )}
              <input
                placeholder={businessType === 'restaurant' ? t('Restaurant name') : t('Shop name')}
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
              />
              <label className="country-select">
                <span>{t('Where is your shop?')}</span>
                <select value={country} onChange={(e) => setCountry(e.target.value)}>
                  {COUNTRIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {countryName(c.id)} · {[c.currency, ...c.extras].join(' + ')}
                    </option>
                  ))}
                </select>
              </label>
              <input
                type="tel"
                placeholder={t('Your phone (WhatsApp)')}
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </>
          )}
          <input
            type="email"
            placeholder={t('Email')}
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            type="password"
            placeholder={t('Password (6 or more letters)')}
            autoComplete={mode === 'new' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {looksLikePin && (
            <p className="form-warning">
              {t('Is this your PIN? A PIN does not work here. It is only for “Switch user” on the shop’s phone. Here you need a password of 6 or more letters or numbers.')}
            </p>
          )}
          {message && <p className={good ? 'good-text' : 'error-text'}>{message}</p>}
          {mode === 'new' ? (
            <>
              <button className="primary-button" disabled={missing !== '' || busy} onClick={() => submit(true, true)}>
                {missing || t('Create account')}
              </button>
              <p className="sheet-note center">
                {t('Already have an account?')}{' '}
                <button className="link-button inline" onClick={() => setMode('login')}>
                  {t('Log in')}
                </button>
              </p>
            </>
          ) : (
            <>
              <button className="primary-button" disabled={!loginReady || busy} onClick={() => submit(false, false)}>
                {t('Log in')}
              </button>
              <p className="sheet-note center">
                <button
                  className="link-button inline"
                  disabled={busy}
                  onClick={() => (email.includes('@') ? forgot() : setMessage(t('Type your email first, then tap "Forgot password?".')))}
                >
                  {t('Forgot password?')}
                </button>
              </p>
              <p className="sheet-note center">
                {t('New shop?')}{' '}
                <button className="link-button inline" onClick={() => setMode('new')}>
                  {t('Create account')}
                </button>
              </p>
            </>
          )}
        </div>
        <div className="locked-note">
          👷 <strong>{t('Workers:')}</strong> {t('your shop owner adds your email under More → Staff first.')}
          {mode === 'login' ? (
            <>
              {' '}
              {t('First time? Type that email and a new password (not your PIN) above, then tap:')}
              <button className="outline-button worker-button" disabled={busy} onClick={makeWorkerLogin}>
                {t('Make your login')}
              </button>
            </>
          ) : (
            <>
              {' '}
              {t('Then tap')}{' '}
              <button className="link-button inline worker-link" onClick={() => setMode('login')}>
                {t('Log in')}
              </button>
              .
            </>
          )}
        </div>
        <p className="login-copyright">
          <img className="login-company" src="/geeldoon-logo.png" alt="Geeldoon" />
          <Copyright />
        </p>
      </div>
    </div>
  );
}

// ---------- Opened from the "set a new password" email ----------
export function NewPasswordScreen() {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function save() {
    setBusy(true);
    setMessage('');
    try {
      await setNewPassword(password);
      location.replace('/'); // start again, logged in
    } catch (error) {
      setMessage(errorText((error as Error).message));
      setBusy(false);
    }
  }
  return (
    <div className="screen">
      <header className="sell-header">
        <h1>MarketPro 🔑</h1>
        <p>{t('Choose a new password for your login.')}</p>
      </header>
      <div className="report">
        <div className="card settings-card form">
          <strong className="login-title">{t('Set a new password')}</strong>
          <input
            type="password"
            placeholder={t('New password (6 or more letters)')}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {message && <p className="error-text">{message}</p>}
          <button className="primary-button" disabled={password.length < 6 || busy} onClick={save}>
            {busy ? t('Saving…') : t('Save and log in')}
          </button>
          <button className="link-button" onClick={() => location.replace('/')}>
            {t('Cancel')}
          </button>
        </div>
      </div>
    </div>
  );
}

// The header used by the waiting and locked screens: shop name and email.
function ShopHeader({ shopName, line }: { shopName: string; line?: string }) {
  const [email, setEmail] = useState('');
  useEffect(() => {
    currentEmail().then((e) => setEmail(e ?? ''));
  }, []);
  return (
    <header className="sell-header">
      <h1>{shopName}</h1>
      <p>{line ?? email}</p>
    </header>
  );
}

// "Check again", WhatsApp, and (for the admin) the admin page link.
function Actions({ shopName, text, onChecked }: { shopName: string; text: string; onChecked: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const link = whatsAppLink(`${text} ${t('Shop:')} ${shopName}`);
  async function check() {
    setBusy(true);
    setMessage('');
    const ok = await checkAccessAgain();
    setBusy(false);
    // (Switched on: this screen is gone, and nobody sees the message.)
    setMessage(ok ? t('Not switched on yet. Send us a WhatsApp message.') : t('Could not check. Is there internet?'));
    onChecked();
  }
  return (
    <>
      {/* Above the buttons: under them a small phone doesn't show it. */}
      {message && <p className="error-text center">{message}</p>}
      {link && (
        <a className="primary-button whatsapp-button" href={link} target="_blank" rel="noreferrer">
          💬 {t('Message MarketPro on WhatsApp')}
        </a>
      )}
      <button className="outline-button" disabled={busy} onClick={check}>
        {busy ? t('Checking…') : t('Check again')}
      </button>
      {isAdmin() && (
        <a className="link-button center-link" href="#admin">
          🛠️ {t('Open the admin page')}
        </a>
      )}
    </>
  );
}

// ---------- 2. Waiting for approval (or not approved) ----------
export function WaitingScreen(props: { shopName: string; rejected: boolean; onChecked: () => void }) {
  return (
    <div className="screen">
      <ShopHeader shopName={props.shopName} />
      <div className="report gate">
        <div className="gate-icon">{props.rejected ? '🚫' : '⏳'}</div>
        <h2 className="gate-title">{props.rejected ? t('Not approved') : t('Waiting for approval')}</h2>
        <p className="gate-text">
          {props.rejected
            ? t('MarketPro did not switch on this shop. Send us a message if you think this is a mistake.')
            : t('Your account is made. MarketPro will check your shop and switch it on, usually the same day.')}
        </p>
        {!props.rejected && (
          <div className="card gate-card">
            <span>🎁</span>
            <strong>{t('Your free month starts when your shop is approved.')}</strong>
          </div>
        )}
        <Actions
          shopName={props.shopName}
          text={props.rejected ? t('Hello, my shop was not approved.') : t('Hello, please approve my shop.')}
          onChecked={props.onChecked}
        />
        <p className="sheet-note center">{t('Are you a worker? Ask your shop owner to add your email under More → Staff. Then log out here and log in again.')}</p>
        <button className="link-button danger" onClick={logOutWhileWaiting}>
          {t('Log out')}
        </button>
      </div>
    </div>
  );
}

// The numbered "How to renew" steps.
export function RenewSteps() {
  return (
    <div className="card renew-card">
      <strong className="card-title">{t('How to renew')}</strong>
      <ol className="renew-steps">
        <li>
          <span>
            {t('Send the monthly payment by Mobile Money to')} <strong>{PAY_NUMBER}</strong>
          </span>
        </li>
        <li>
          <span>{t('Send us a WhatsApp message with your shop name.')}</span>
        </li>
        <li>
          <span>
            {t('We switch your shop back on, then tap')} <strong>{t('Check again')}</strong>.
          </span>
        </li>
      </ol>
    </div>
  );
}

// ---------- 4. Month ended: please renew ----------
export function LockedScreen(props: { shopName: string; paidUntil: Date; onChecked: () => void }) {
  return (
    <div className="screen">
      <ShopHeader shopName={props.shopName} line={t('Paid until {day}', { day: formatDay(props.paidUntil) })} />
      <div className="report gate">
        <div className="gate-icon red">🔒</div>
        <h2 className="gate-title">{t('Your month has ended')}</h2>
        <p className="gate-text">{t('Pay for the next month to keep selling.')}</p>
        <div className="safe-note">✅ {t('Your sales, stock and credit are all safe.')}</div>
        <RenewSteps />
        <Actions shopName={props.shopName} text={t('Hello, I paid for next month.')} onChecked={props.onChecked} />
      </div>
    </div>
  );
}

// On the Sell screen when the phone's own date or time is wrong.
export function WrongClock() {
  const right = rightTimeIfWrong();
  if (!right) return null;
  return (
    <div className="renew-reminder-wrap">
      <div className="renew-reminder">
        <span className="renew-reminder-icon">🕒</span>
        <span className="renew-reminder-text">
          <strong>{t('The date or time on this phone is wrong')}</strong>
          {t('It is now {day}, {time}. Set it in the phone’s settings, or your sales go under the wrong day.', { day: formatDayYear(right), time: clock(right) })}
        </span>
      </div>
    </div>
  );
}

// ---------- 3. Reminder on the Sell screen, in the last days ----------
export function RenewReminder({ access }: { access: Access }) {
  const [open, setOpen] = useState(false);
  if (access.kind !== 'active' || access.daysLeft === null || !access.paidUntil) return null;
  if (access.daysLeft > REMIND_DAYS) return null;
  const { daysLeft, paidUntil, freeMonth } = access;
  const days = tn(daysLeft, '1 day left', '{n} days left');
  return (
    <div className="renew-reminder-wrap">
      <button className="renew-reminder" onClick={() => setOpen(!open)}>
        <span className="renew-reminder-icon">🎁</span>
        <span className="renew-reminder-text">
          <strong>
            {freeMonth ? t('Free month') : t('Your month')}: {days}
          </strong>
          {t('Ends {day}. Tap to see how to pay.', { day: formatDay(paidUntil) })}
        </span>
        <span className="renew-reminder-arrow">{open ? '⌄' : '›'}</span>
      </button>
      {open && <RenewSteps />}
    </div>
  );
}
