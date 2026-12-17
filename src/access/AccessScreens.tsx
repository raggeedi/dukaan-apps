import { useEffect, useState } from 'react';
import { checkAccessAgain, currentEmail, logIn, logOutWhileWaiting, sendPasswordEmail, setNewPassword } from '../sync/account';
import { linkError } from '../sync/supabase';
import { formatDay } from '../lib/dates';
import { REMIND_DAYS, isAdmin, type Access } from './access';
import { MONTHLY_PRICE, PAY_NUMBER, blank, whatsAppLink } from './renewInfo';

// The screens a shop sees when it may not use the app (yet):
// Welcome (not logged in), Waiting for approval, and Month ended.
// Plus the reminder shown on the Sell screen in the last days of the month.

// ---------- 1. First time opening the app ----------
export function WelcomeScreen() {
  const [mode, setMode] = useState<'new' | 'login'>(linkError ? 'login' : 'new');
  const [shopName, setShopName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  // An old "new password" link opens the app with an error: say so.
  const [message, setMessage] = useState(linkError ? `${linkError}. Tap "Forgot password?" again.` : '');
  const [good, setGood] = useState(false); // the message is good news, not an error

  async function submit(newAccount: boolean, withShop: boolean) {
    setBusy(true);
    setMessage('');
    setGood(false);
    try {
      const shop = withShop ? { name: shopName.trim(), phone: phone.trim() } : undefined;
      const result = await logIn(email.trim(), password, newAccount, shop);
      if (result === 'check-email') {
        setMessage('✅ Account made. Open the email we sent you, tap the link, then log in here.');
        setGood(true);
        setMode('login');
      } else {
        location.reload(); // start again, linked to the online shop
      }
    } catch (error) {
      setMessage((error as Error).message);
    }
    setBusy(false);
  }

  async function forgot() {
    setBusy(true);
    setMessage('');
    try {
      await sendPasswordEmail(email.trim());
      setMessage('📧 We sent you an email. Open it and tap the link to set a new password. Check Spam too.');
      setGood(true);
    } catch (error) {
      setMessage((error as Error).message);
      setGood(false);
    }
    setBusy(false);
  }

  const loginReady = email.includes('@') && password.length >= 6;
  const newReady = loginReady && shopName.trim().length > 0 && phone.trim().length >= 7;

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>MarketPro 👋</h1>
        <p>{mode === 'new' ? 'Welcome! Make an account for your shop.' : 'Welcome back! Log in to your shop.'}</p>
      </header>
      <div className="report">
        <div className="card settings-card form">
          <strong className="login-title">{mode === 'new' ? 'Create your shop' : 'Log in'}</strong>
          {mode === 'new' && (
            <>
              <input placeholder="Shop name" value={shopName} onChange={(e) => setShopName(e.target.value)} />
              <input
                type="tel"
                placeholder="Your phone (WhatsApp)"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </>
          )}
          <input
            type="email"
            placeholder="Email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            type="password"
            placeholder="Password (6 or more letters)"
            autoComplete={mode === 'new' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {message && <p className={good ? 'good-text' : 'error-text'}>{message}</p>}
          {mode === 'new' ? (
            <>
              <button className="primary-button" disabled={!newReady || busy} onClick={() => submit(true, true)}>
                Create account
              </button>
              <p className="sheet-note center">
                Already have an account?{' '}
                <button className="link-button inline" onClick={() => setMode('login')}>
                  Log in
                </button>
              </p>
            </>
          ) : (
            <>
              <button className="primary-button" disabled={!loginReady || busy} onClick={() => submit(false, false)}>
                Log in
              </button>
              <p className="sheet-note center">
                <button
                  className="link-button inline"
                  disabled={busy}
                  onClick={() => (email.includes('@') ? forgot() : setMessage('Type your email first, then tap "Forgot password?".'))}
                >
                  Forgot password?
                </button>
              </p>
              <p className="sheet-note center">
                New shop?{' '}
                <button className="link-button inline" onClick={() => setMode('new')}>
                  Create account
                </button>
              </p>
            </>
          )}
        </div>
        <div className="locked-note">
          👷 <strong>Workers:</strong> your shop owner adds your email under More → Staff first.
          {mode === 'login' ? (
            <>
              {' '}
              First time? Type that email and a new password, then{' '}
              <button
                className="link-button inline worker-link"
                disabled={!loginReady || busy}
                onClick={() => submit(true, false)}
              >
                make your login
              </button>
              .
            </>
          ) : (
            <>
              {' '}
              Then tap{' '}
              <button className="link-button inline worker-link" onClick={() => setMode('login')}>
                Log in
              </button>
              .
            </>
          )}
        </div>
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
      setMessage((error as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="screen">
      <header className="sell-header">
        <h1>MarketPro 🔑</h1>
        <p>Choose a new password for your login.</p>
      </header>
      <div className="report">
        <div className="card settings-card form">
          <strong className="login-title">Set a new password</strong>
          <input
            type="password"
            placeholder="New password (6 or more letters)"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {message && <p className="error-text">{message}</p>}
          <button className="primary-button" disabled={password.length < 6 || busy} onClick={save}>
            {busy ? 'Saving…' : 'Save and log in'}
          </button>
          <button className="link-button" onClick={() => location.replace('/')}>
            Cancel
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
  const link = whatsAppLink(`${text} Shop: ${shopName}`);
  async function check() {
    setBusy(true);
    setMessage('');
    const ok = await checkAccessAgain();
    setBusy(false);
    if (!ok) setMessage('Could not check. Is there internet?');
    onChecked();
  }
  return (
    <>
      {link && (
        <a className="primary-button whatsapp-button" href={link} target="_blank" rel="noreferrer">
          💬 Message MarketPro on WhatsApp
        </a>
      )}
      <button className="outline-button" disabled={busy} onClick={check}>
        {busy ? 'Checking…' : 'Check again'}
      </button>
      {message && <p className="error-text center">{message}</p>}
      {isAdmin() && (
        <a className="link-button center-link" href="#admin">
          🛠️ Open the admin page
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
        <h2 className="gate-title">{props.rejected ? 'Not approved' : 'Waiting for approval'}</h2>
        <p className="gate-text">
          {props.rejected
            ? 'MarketPro did not switch on this shop. Send us a message if you think this is a mistake.'
            : 'Your account is made. MarketPro will check your shop and switch it on, usually the same day.'}
        </p>
        {!props.rejected && (
          <div className="card gate-card">
            <span>🎁</span>
            <strong>Your free month starts when your shop is approved.</strong>
          </div>
        )}
        <Actions
          shopName={props.shopName}
          text={props.rejected ? 'Hello, my shop was not approved.' : 'Hello, please approve my shop.'}
          onChecked={props.onChecked}
        />
        <button className="link-button danger" onClick={logOutWhileWaiting}>
          Log out
        </button>
      </div>
    </div>
  );
}

// The numbered "How to renew" steps.
export function RenewSteps() {
  return (
    <div className="card renew-card">
      <strong className="card-title">How to renew</strong>
      <ol className="renew-steps">
        <li>
          <span>
            Send <strong>{blank(MONTHLY_PRICE)}</strong> by Mobile Money to <strong>{blank(PAY_NUMBER)}</strong>
          </span>
        </li>
        <li>
          <span>Send us a WhatsApp message with your shop name.</span>
        </li>
        <li>
          <span>
            We switch your shop back on, then tap <strong>Check again</strong>.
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
      <ShopHeader shopName={props.shopName} line={`Paid until ${formatDay(props.paidUntil)}`} />
      <div className="report gate">
        <div className="gate-icon red">🔒</div>
        <h2 className="gate-title">Your month has ended</h2>
        <p className="gate-text">Pay for the next month to keep selling.</p>
        <div className="safe-note">✅ Your sales, stock and credit are all safe.</div>
        <RenewSteps />
        <Actions shopName={props.shopName} text="Hello, I paid for next month." onChecked={props.onChecked} />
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
  const days = daysLeft === 1 ? '1 day left' : `${daysLeft} days left`;
  return (
    <div className="renew-reminder-wrap">
      <button className="renew-reminder" onClick={() => setOpen(!open)}>
        <span className="renew-reminder-icon">🎁</span>
        <span className="renew-reminder-text">
          <strong>
            {freeMonth ? 'Free month' : 'Your month'}: {days}
          </strong>
          Ends {formatDay(paidUntil)}. Tap to see how to pay.
        </span>
        <span className="renew-reminder-arrow">{open ? '⌄' : '›'}</span>
      </button>
      {open && <RenewSteps />}
    </div>
  );
}
