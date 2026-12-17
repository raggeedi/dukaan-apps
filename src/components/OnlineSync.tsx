import { useEffect, useState } from 'react';
import { useStatus } from '@powersync/react';
import { onlineConfigured, missingSettings } from '../sync/supabase';
import { currentEmail, linkProblem, logIn, logOut, whenStarted } from '../sync/account';
import { formatTime, sameDay } from '../lib/dates';
import { onlineRole } from '../db/database';
import { clearRefusedChanges, refusedChanges } from '../sync/connector';

// How long the connection may be down before the card calls it a problem.
const LONG_DOWN_MS = 2 * 60_000;

// The "Online" card on the More tab: log in to back up the shop online
// and share it between phones. Without logging in, the app works offline only.
export function OnlineSync() {
  const status = useStatus(); // PowerSync's live sync status
  const [email, setEmail] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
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
    Promise.all([currentEmail(), whenStarted()]).then(([e]) => {
      setEmail(e);
      setProblemText(linkProblem);
      setChecked(true);
    });
  }, []);

  if (!onlineConfigured) {
    return (
      <div className="card settings-card">
        <p className="sheet-note">Online backup is not set up in this version of the app yet.</p>
        <p className="sheet-note">Missing: {missingSettings.join(', ')}</p>
      </div>
    );
  }
  if (!checked) return null;

  async function submit(newAccount: boolean) {
    setBusy(true);
    setMessage('');
    try {
      const result = await logIn(typedEmail.trim(), password, newAccount);
      if (result === 'check-email') {
        setMessage('Account made. Open the email we sent you, tap the link, then log in here.');
      } else {
        // Start fresh, so every screen uses the online shop and your role in it.
        location.reload();
      }
    } catch (error) {
      setMessage((error as Error).message);
    }
    setBusy(false);
  }

  // Logged in: who you are, whether the phone is up to date, and Log out.
  if (email) {
    // The small badge at the top right, and its colour.
    // Down for a short time with internet on: just reconnecting, not a problem.
    const longDown = downSince !== null && Date.now() - downSince > LONG_DOWN_MS;
    const noInternet = !navigator.onLine;
    const [badge, badgeClass] = !status.connected
      ? noInternet || longDown
        ? ['Offline', 'off']
        : ['Connecting…', 'busy']
      : status.dataFlowStatus.uploading
        ? ['Sending…', 'busy']
        : status.dataFlowStatus.downloading
          ? ['Getting…', 'busy']
          : ['✓ Up to date', 'ok'];
    // If PowerSync could not connect or send, show why, to help fix setup.
    const syncError = (status.dataFlowStatus.downloadError ?? status.dataFlowStatus.uploadError)?.message;
    const problem = problemText || (longDown && !noInternet ? syncError : undefined);
    const synced = status.lastSyncedAt;
    const syncedText = !synced
      ? 'Not yet'
      : sameDay(synced, new Date())
        ? `Today, ${synced.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
        : formatTime(synced.toISOString());
    return (
      <div className="card account-card">
        <div className="account-top">
          <span className="account-avatar">{email[0].toUpperCase()}</span>
          <span className="account-who">
            <small>Logged in as</small>
            <strong>{email}</strong>
          </span>
          <span className={`sync-badge ${badgeClass}`}>{badge}</span>
        </div>
        <div className="account-stats">
          <div>
            <small>Last synced</small>
            <strong>{syncedText}</strong>
          </div>
          <div>
            <small>Your role</small>
            <strong>{onlineRole() === 'cashier' ? 'Cashier' : 'Owner'}</strong>
          </div>
        </div>
        {!status.connected && (noInternet || longDown) && (
          <p className="sheet-note">No connection. Changes are saved on the phone and go up when there is internet.</p>
        )}
        {problem && <p className="sheet-note c-neg">Problem: {problem}</p>}
        <RefusedList />
        <button className="logout-button" onClick={logOut}>
          Log out
        </button>
        <p className="sheet-note center">Logging out empties this phone. Your data stays safe online.</p>
      </div>
    );
  }

  // Logged out: the login form.
  const ready = typedEmail.includes('@') && password.length >= 6;
  return (
    <div className="card settings-card form">
      <strong className="login-title">Log in to your shop</strong>
      <p className="sheet-note">
        Back up your shop and use it on more than one phone. On the first phone, what is on it goes online. On another
        phone, its own data is replaced by the online shop.
      </p>
      <input
        type="email"
        placeholder="Email"
        autoComplete="email"
        value={typedEmail}
        onChange={(e) => setTypedEmail(e.target.value)}
      />
      <input
        type="password"
        placeholder="Password (6 or more letters)"
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {message && <p className="error-text">{message}</p>}
      <button className="primary-button" disabled={!ready || busy} onClick={() => submit(false)}>
        Log in
      </button>
      <p className="sheet-note center">
        New here?{' '}
        <button className="link-button inline" disabled={!ready || busy} onClick={() => submit(true)}>
          Create account
        </button>
      </p>
      <p className="sheet-note">
        <strong>Worker?</strong> Ask the owner to add your email under Staff first. Then make an account here with that
        email, and you join their shop.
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
        <strong>{list.length === 1 ? '1 change was' : `${list.length} changes were`} not saved online:</strong>
      </p>
      {list.map((r) => (
        <p key={r.at}>
          {r.table}: {r.message}
        </p>
      ))}
      <button
        className="link-button"
        onClick={() => {
          clearRefusedChanges();
          setList([]);
        }}
      >
        Hide
      </button>
    </div>
  );
}
