import { useEffect, useState } from 'react';
import { useStatus } from '@powersync/react';
import { onlineConfigured, missingSettings } from '../sync/supabase';
import { currentEmail, linkProblem, logIn, logOut, whenStarted } from '../sync/account';
import { formatTime } from '../lib/dates';
import { clearRefusedChanges, refusedChanges } from '../sync/connector';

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

  // Logged in: show if the phone is up to date.
  if (email) {
    const state = !status.connected
      ? 'Offline. Changes are saved on the phone and go up when there is internet.'
      : status.dataFlowStatus.uploading
        ? 'Sending changes…'
        : status.dataFlowStatus.downloading
          ? 'Getting changes…'
          : 'Up to date ✓';
    // If PowerSync could not connect or send, show why, to help fix setup.
    const problem = problemText || (status.dataFlowStatus.downloadError ?? status.dataFlowStatus.uploadError)?.message;
    return (
      <div className="card settings-card">
        <p className="sheet-note">
          Logged in as <strong>{email}</strong>
        </p>
        <p>
          <strong>{state}</strong>
          {status.lastSyncedAt && (
            <>
              <br />
              <small className="sheet-note">Last synced {formatTime(status.lastSyncedAt.toISOString())}</small>
            </>
          )}
        </p>
        {problem && <p className="sheet-note c-neg">Problem: {problem}</p>}
        <RefusedList />
        <button className="link-button danger" onClick={logOut}>
          Log out (empties this phone, your data stays online)
        </button>
      </div>
    );
  }

  // Logged out: the login form.
  const ready = typedEmail.includes('@') && password.length >= 6;
  return (
    <div className="card settings-card form">
      <p className="sheet-note">
        Log in to back up your shop and use it on more than one phone. On the first phone, what is on it goes online. On
        another phone, its own data is replaced by the online shop.
      </p>
      <p className="sheet-note">
        <strong>Worker?</strong> Ask the owner to add your email under More → Staff first. Then make an account here
        with that email, and you join their shop.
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
      <div className="row-buttons">
        <button className="primary-button" disabled={!ready || busy} onClick={() => submit(false)}>
          Log in
        </button>
        <button className="secondary-button" disabled={!ready || busy} onClick={() => submit(true)}>
          Create account
        </button>
      </div>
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
