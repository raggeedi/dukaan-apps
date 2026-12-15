import { useEffect, useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Shop, Staff } from '../db/schema';
import { CURRENCIES } from '../lib/money';
import { shopId } from '../db/database';
import { useSession } from '../session/SessionContext';
import { SwitchUserSheet } from '../components/SwitchUserSheet';
import { OnlineSync } from '../components/OnlineSync';
import {
  addStaff,
  clearDemoData,
  removeStaff,
  saveShop,
  setStaffEmail,
  setStaffPin,
} from '../settings/settingsActions';

// The More tab: who is using the app, shop settings, staff and demo data.
// A cashier only sees "Switch user"; the rest is for the owner.
export function MoreScreen() {
  const { staff: me, isOwner, workerPhone } = useSession();
  const [switching, setSwitching] = useState(false);

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>More</h1>
        <p>
          Using the app as {me?.name ?? (workerPhone ? 'Worker' : 'Owner')} ({isOwner ? 'owner' : 'cashier'})
        </p>
      </header>

      <div className="report">
        {!workerPhone && (
          <button className="primary-button" onClick={() => setSwitching(true)}>
            🔄 Switch user
          </button>
        )}

        {isOwner ? (
          <>
            <h3>Online backup</h3>
            <OnlineSync />
            <ShopSettings />
            <StaffSettings />
            <DemoData />
          </>
        ) : (
          <>
            <p className="sheet-note">Shop settings, staff and profit are only for the owner.</p>
            {workerPhone && (
              <>
                <h3>Online backup</h3>
                <OnlineSync />
              </>
            )}
          </>
        )}
      </div>

      {switching && <SwitchUserSheet onClose={() => setSwitching(false)} />}
    </div>
  );
}

// ---- Shop name and currency ----
function ShopSettings() {
  const { data: shops } = useQuery<Shop>(
    // The current shop first (right after logging in, the phone's old shop row
    // is still there for a moment, until the online one arrives).
    'SELECT * FROM shops ORDER BY id = ? DESC LIMIT 1',
    [shopId()],
  );
  const shop = shops[0];
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState('UGX');
  const [saved, setSaved] = useState(false);

  // Fill the boxes once the shop row has loaded.
  useEffect(() => {
    if (shop) {
      setName(shop.name ?? '');
      setCurrency(shop.currency ?? 'UGX');
    }
  }, [shop?.id]);

  async function save() {
    await saveShop(name.trim() || 'My Duka', currency);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <>
      <h3>Shop</h3>
      <div className="card form settings-card">
        <label>
          Shop name
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Currency
          <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <button className="secondary-button" onClick={save}>
          {saved ? 'Saved ✓' : 'Save'}
        </button>
      </div>
    </>
  );
}

// ---- Staff and PINs ----
function StaffSettings() {
  const { data: everyone } = useQuery<Staff>('SELECT * FROM staff ORDER BY role DESC, name');
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [pinFor, setPinFor] = useState<Staff | null>(null);
  const [newPin, setNewPin] = useState('');
  const [emailFor, setEmailFor] = useState<Staff | null>(null);
  const [newEmail, setNewEmail] = useState('');

  async function add() {
    await addStaff(name.trim(), 'cashier', pin, email);
    setName('');
    setPin('');
    setEmail('');
  }

  async function saveEmail() {
    if (!emailFor) return;
    await setStaffEmail(emailFor.id, newEmail);
    setEmailFor(null);
    setNewEmail('');
  }

  const looksLikeEmail = (v: string) => v.trim() === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim());

  async function savePin() {
    if (!pinFor) return;
    await setStaffPin(pinFor.id, newPin);
    setPinFor(null);
    setNewPin('');
  }

  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);

  return (
    <>
      <h3>Staff</h3>
      <div className="card">
        {everyone.map((s) => (
          <div className="history-row" key={s.id}>
            <span>
              <strong>
                {s.name} {s.pin_hash ? '🔒' : ''}
              </strong>
              <small>{s.role === 'owner' ? 'Owner: sees everything' : 'Cashier: sells, no profit or settings'}</small>
              {s.email && (
                <small>
                  📱 {s.email} · {s.user_id ? 'logged in on own phone' : 'not logged in yet'}
                </small>
              )}
            </span>
            <span className="row-buttons">
              {s.role !== 'owner' && !s.user_id && (
                <button
                  className="link-button"
                  onClick={() => {
                    setEmailFor(s);
                    setNewEmail(s.email ?? '');
                  }}
                >
                  Email
                </button>
              )}
              <button className="link-button" onClick={() => setPinFor(s)}>
                {s.pin_hash ? 'PIN' : 'Set PIN'}
              </button>
              {s.role !== 'owner' && (
                <button className="link-button danger" onClick={() => removeStaff(s.id)}>
                  Remove
                </button>
              )}
            </span>
          </div>
        ))}

        {pinFor && (
          <div className="count-row inline-form">
            <input
              type="password"
              inputMode="numeric"
              placeholder={`New PIN for ${pinFor.name}`}
              value={newPin}
              onChange={(e) => setNewPin(digits(e.target.value))}
              autoFocus
            />
            <button className="secondary-button" disabled={newPin.length < 4} onClick={savePin}>
              Save
            </button>
          </div>
        )}

        {emailFor && (
          <div className="count-row inline-form">
            <input
              type="email"
              placeholder={`Email for ${emailFor.name}`}
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              autoFocus
            />
            <button className="secondary-button" disabled={!looksLikeEmail(newEmail)} onClick={saveEmail}>
              Save
            </button>
          </div>
        )}

        <p className="sheet-note">Add a cashier (PIN of 4 to 6 numbers):</p>
        <div className="count-row inline-form">
          <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <input
            type="password"
            inputMode="numeric"
            placeholder="PIN"
            value={pin}
            onChange={(e) => setPin(digits(e.target.value))}
            className="pin-small"
          />
          <button
            className="secondary-button"
            disabled={name.trim() === '' || pin.length < 4 || !looksLikeEmail(email)}
            onClick={add}
          >
            Add
          </button>
        </div>
        <div className="count-row inline-form">
          <input
            type="email"
            placeholder="Their email (optional)"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <p className="sheet-note">
          With an email, the worker can use their own phone: they open the app, go to More → Online backup and make an
          account with that same email. They join this shop as a cashier. This needs Online backup turned on here.
          Removing them here takes their access away.
        </p>
      </div>
    </>
  );
}

// ---- Clear demo data ----
function DemoData() {
  const [confirming, setConfirming] = useState(false);
  const [alsoProducts, setAlsoProducts] = useState(false);
  const [done, setDone] = useState(false);

  async function clear() {
    await clearDemoData(alsoProducts);
    setConfirming(false);
    setDone(true);
  }

  return (
    <>
      <h3>Demo data</h3>
      <div className="card settings-card">
        {done ? (
          <p className="sheet-note">Demo data cleared. The app is ready for your real shop.</p>
        ) : !confirming ? (
          <>
            <p className="sheet-note">
              Remove the fake sales, clients, credit book and stock history before you use the app for real.
            </p>
            <button className="danger-button" onClick={() => setConfirming(true)}>
              Clear demo data
            </button>
          </>
        ) : (
          <>
            <p className="sheet-note">
              <strong>This can't be undone.</strong> All sales, clients, the credit book and stock history on this phone
              will be deleted. Shop name and staff stay.
            </p>
            <label className="check-row">
              <input type="checkbox" checked={alsoProducts} onChange={(e) => setAlsoProducts(e.target.checked)} />
              Also delete the demo products
            </label>
            <div className="count-row">
              <button className="link-button" onClick={() => setConfirming(false)}>
                Cancel
              </button>
              <button className="danger-button" onClick={clear}>
                Yes, delete it
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );
}
