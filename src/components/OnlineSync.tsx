import { useEffect, useState } from 'react';
import { useStatus } from '@powersync/react';
import { onlineConfigured, missingSettings } from '../sync/supabase';
import { currentEmail, linkProblem, logIn, logOut, loginWorks, whenStarted } from '../sync/account';
import { clock, formatTime, sameDay } from '../lib/dates';
import { onlineRole } from '../db/database';
import { clearRefusedChanges, lastUploadError, refusedChanges } from '../sync/connector';
import { errorText, t, tn } from '../i18n/i18n';
import { Wordmark } from './Wordmark';
import { usePendingChanges } from '../sync/usePendingChanges';

// How long the connection may be down before the card calls it a problem.
const LONG_DOWN_MS = 2 * 60_000;

// The "Online" card on the More tab: log in to back up the shop online
// and share it between phones. Without logging in, the app works offline only.
export function OnlineSync() {
  const status = useStatus(); // PowerSync's live sync status
  const pending = usePendingChanges(); // changes on this phone not online yet
  const [email, setEmail] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [works, setWorks] = useState(true); // false when the login on this phone has ended
  const [typedEmail, setTypedEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [problemText, setProblemText] = useState('');
  // When the sync connection last dropped (null while connected). Phones drop
  // it often for a moment; it only counts as a problem after a while.
  const [downSince, setDownSince] = useState<number | null>(null);
  const [, setTick] = useState(0);
  useEffect(() => {
    if (status.connected) setDownSince(null);
    else setDownSince((since) => since ?? Date.now());
  }, [status.connected]);
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 10_000); // look again every 10 seconds
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    Promise.all([currentEmail(), whenStarted()]).then(async ([e]) => {
      setEmail(e);
      setWorks(await loginWorks());
      setProblemText(linkProblem);
      setChecked(true);
    });
  }, []);

  if (!onlineConfigured) {
    return (
      <div className="card settings-card">
        <p className="sheet-note">{t('Online backup is not set up in this version of the app yet.')}</p>
        <p className="sheet-note">{t('Missing:')} {missingSettings.join(', ')}</p>
      </div>
    );
  }
  if (!checked) return null;

  async function submit(newAccount: boolean, loginEmail = typedEmail.trim()) {
    setBusy(true);
    setMessage('');
    try {
      const result = await logIn(loginEmail, password, newAccount);
      if (result === 'check-email') {
        setMessage(t('Account made. Open the email we sent you, tap the link, then log in here.'));
      } else if (result === 'check-email-again') {
        setMessage(t('This email was used before, but not confirmed. Open the new email we sent you and tap the link. Then log in with the first password you chose.'));
      } else {
        // Start fresh, so every screen uses the online shop and your role in it.
        location.reload();
      }
    } catch (error) {
      setMessage(errorText((error as Error).message));
    }
    setBusy(false);
  }

  // Logged in: who you are, whether the phone is up to date, and Log out.
  if (email !== null) {
    // The small badge at the top right, and its colour.
    // Down for a short time with internet on: just reconnecting, not a problem.
    const longDown = downSince !== null && Date.now() - downSince > LONG_DOWN_MS;
    const noInternet = !navigator.onLine;
    // No internet on the phone: offline, even if PowerSync hasn't noticed yet.
    // "Up to date" only when nothing made here is still waiting to go up.
    const [badge, badgeClass] = noInternet
      ? [t('Offline'), 'off']
      : !status.connected
        ? longDown
          ? [t('Offline'), 'off']
          : [t('Connecting…'), 'busy']
        : status.dataFlowStatus.uploading || pending > 0
          ? [t('Sending…'), 'busy']
          : status.dataFlowStatus.downloading
            ? [t('Getting…'), 'busy']
            : [`✓ ${t('Up to date')}`, 'ok'];
    // If PowerSync could not connect or send, show why, to help fix setup.
    const syncError = (status.dataFlowStatus.downloadError ?? status.dataFlowStatus.uploadError)?.message;
    const problem = problemText || (longDown && !noInternet ? syncError : undefined);
    const synced = status.lastSyncedAt;
    const syncedText = !synced
      ? t('Not yet')
      : sameDay(synced, new Date())
        ? `${t('Today')}, ${clock(synced)}`
        : formatTime(synced.toISOString());
    return (
      <div className="card account-card">
        <div className="account-top">
          <span className="account-avatar">{(email[0] ?? '?').toUpperCase()}</span>
          <span className="account-who">
            <small>{t('Logged in as')}</small>
            <strong>{email || t('Your shop')}</strong>
          </span>
          {works ? (
            <span className={`sync-badge ${badgeClass}`}>{badge}</span>
          ) : (
            <span className="sync-badge off">{t('Logged out')}</span>
          )}
        </div>
        <div className="account-stats">
          <div>
            <small>{t('Last synced')}</small>
            <strong>{syncedText}</strong>
          </div>
          <div>
            <small>{t('Your role')}</small>
            <strong>{onlineRole() === 'cashier' ? t('Cashier') : t('Owner')}</strong>
          </div>
        </div>
        {(noInternet || (!status.connected && longDown)) && (
          <p className="sheet-note">{t('No connection. Changes are saved on the phone and go up when there is internet.')}</p>
        )}
        {pending > 0 && (
          <p className="sheet-note">
            {tn(pending, '1 change on this phone is not online yet.', '{n} changes on this phone are not online yet.')}
          </p>
        )}
        {/* Changes that keep failing to go up: say why (send a photo of it to support). */}
        {pending > 0 && lastUploadError && !noInternet && (
          <p className="sheet-note c-neg">
            {t('Last try failed:')} {lastUploadError}
          </p>
        )}
        {problem && works && <p className="sheet-note c-neg">{t('Problem:')} {problem}</p>}
        {!works && (
          // The login ended (or couldn't be renewed on a weak network). The
          // phone keeps its data; logging in again lets changes go online.
          <div className="form">
            <p className="sheet-note c-neg">
              {t('Your login has ended. Type your password to log in again, so changes go online.')}
            </p>
            {!email && (
              <input
                type="email"
                placeholder={t('Email')}
                autoComplete="email"
                value={typedEmail}
                onChange={(e) => setTypedEmail(e.target.value)}
              />
            )}
            <input
              type="password"
              placeholder={t('Password (6 or more letters)')}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            {message && <p className="error-text">{message}</p>}
            <button
              className="primary-button"
              disabled={password.length < 6 || (!email && !typedEmail.includes('@')) || busy}
              onClick={() => submit(false, email || typedEmail.trim())}
            >
              {t('Log in again')}
            </button>
          </div>
        )}
        <RefusedList />
        <button className="logout-button" onClick={logOut}>
          {t('Log out')}
        </button>
        <p className="sheet-note center">{t('Logging out empties this phone. Your data stays safe online.')}</p>
      </div>
    );
  }

  // Logged out: the login form.
  const ready = typedEmail.includes('@') && password.length >= 6;
  return (
    <div className="card settings-card form">
      {/* The app's icon and name at the top of this login card too. */}
      <div className="card-brand">
        <img src="/icon-192.png" alt="" />
        <Wordmark small />
      </div>
      <strong className="login-title">{t('Log in to your shop')}</strong>
      <p className="sheet-note">
        {t(
          'Back up your shop and use it on more than one phone. On the first phone, what is on it goes online. On another phone, its own data is replaced by the online shop.',
        )}
      </p>
      <input
        type="email"
        placeholder={t('Email')}
        autoComplete="email"
        value={typedEmail}
        onChange={(e) => setTypedEmail(e.target.value)}
      />
      <input
        type="password"
        placeholder={t('Password (6 or more letters)')}
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {message && <p className="error-text">{message}</p>}
      <button className="primary-button" disabled={!ready || busy} onClick={() => submit(false)}>
        {t('Log in')}
      </button>
      <p className="sheet-note center">
        {t('New here?')}{' '}
        <button className="link-button inline" disabled={!ready || busy} onClick={() => submit(true)}>
          {t('Create account')}
        </button>
      </p>
      <p className="sheet-note">
        <strong>{t('Worker?')}</strong>{' '}
        {t('Ask the owner to add your email under Staff first. Then make an account here with that email, and you join their shop.')}
      </p>
    </div>
  );
}

// Changes Supabase refused (they stay on this phone only). Shown in red with
// the reason, so a setup problem can be found and fixed.
function RefusedList() {
  const [list, setList] = useState(refusedChanges);
  useEffect(() => {
    const timer = setInterval(() => setList(refusedChanges()), 3000); // look again every few seconds
    return () => clearInterval(timer);
  }, []);
  if (list.length === 0) return null;
  return (
    <div className="sheet-note c-neg">
      <p>
        <strong>{tn(list.length, '1 change was not saved online:', '{n} changes were not saved online:')}</strong>
      </p>
      {list.map((r) => (
        <p key={r.at}>
          {/* (The table only helps with the database's own words, not with ours.) */}
          {/\(code /.test(r.message) ? `${r.table}: ` : ''}
          {r.message}
        </p>
      ))}
      <button
        className="link-button"
        onClick={() => {
          clearRefusedChanges();
          setList([]);
        }}
      >
        {t('Hide')}
      </button>
    </div>
  );
}
