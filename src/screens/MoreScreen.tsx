import { useEffect, useRef, useState, type ReactNode } from 'react';
import { staffName } from '../lib/staffName';
import { useQuery } from '@powersync/react';
import type { Shop, Staff } from '../db/schema';
import { demoWasCleared, isOnlineShop, shopId } from '../db/database';
import { onlineConfigured } from '../sync/supabase';
import { useSession } from '../session/SessionContext';
import { SwitchUserSheet } from '../components/SwitchUserSheet';
import { OnlineSync } from '../components/OnlineSync';
import { isAdmin } from '../access/access';
import {
  addStaff,
  clearDemoData,
  removeStaff,
  saveShop,
  setStaffEmail,
  setStaffPin,
} from '../settings/settingsActions';
import { t, tn } from '../i18n/i18n';
import { useBusy } from '../lib/useBusy';
import { showIt } from '../lib/showIt';
import { useWaitingRows } from '../sync/usePendingChanges';
import { LanguagePicker } from '../i18n/LanguagePicker';
import { Copyright, Wordmark } from '../components/Wordmark';
import { fillRestaurantDemo, hasRestaurantDemo, removeRestaurantDemo } from '../restaurant/demoRestaurant';
import { isPlateMode } from '../lib/units';
import { setBusinessType, type BusinessType } from '../restaurant/restaurantActions';
import meatPhoto from '../assets/meat-shop.jpg';
import { setMeatShop } from '../meat/meatActions';
import { hasMeatMarks } from '../lib/meat';
import { readJson } from '../lib/shopMoney';
import { MoneySettings, MoneySummary } from '../settings/MoneySettings';
import { ReceiptSettingsPanel, ReceiptSummary } from '../receipts/ReceiptSettingsPanel';
import { PhotoCredits } from '../components/FoodPhotos';
import { APP_VERSION, checkForUpdate } from '../lib/appUpdate';

// The More tab: who is using the app, shop settings, staff and demo data.
// A cashier only sees "Switch user"; the rest is for the owner.
type Row = 'shop' | 'money' | 'staff' | 'receipts' | 'demo' | 'restaurantDemo';
type Props = { restaurant?: boolean };

export function MoreScreen({ restaurant = false }: Props) {
  const { staff: me, isOwner, workerPhone } = useSession();
  const [switching, setSwitching] = useState(false);
  const [credits, setCredits] = useState(false);
  // Which "Your shop" row is open (shop, staff, tables or demo), or none.
  const [open, setOpen] = useState<Row | null>(null);
  // Shop name and staff are "inside": only shown once this phone is logged in
  // (linked to the online shop). If online backup isn't set up in this
  // version of the app, they are always shown, so the app still works.
  const loggedIn = isOnlineShop() || !onlineConfigured;
  const toggle = (row: Row) => setOpen(open === row ? null : row);

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>{t('More')}</h1>
        <p>
          {t('Using the app as {name} ({role})', {
            name: me?.name ? staffName(me.name) : isOwner ? t('Owner') : t('Worker'),
            role: isOwner ? t('owner') : t('cashier'),
          })}
        </p>
      </header>

      <div className="report">
        {isAdmin() && (
          <a className="shop-row admin-row" href="#admin">
            <span className="shop-row-icon">🛠️</span>
            <span className="shop-row-text">
              <small>{t('Admin')}</small>
              <strong>{t('MarketPro shops')}</strong>
            </span>
            <span className="shop-row-arrow">›</span>
          </a>
        )}
        {!workerPhone && (
          <button className="primary-button" onClick={() => setSwitching(true)}>
            🔄 {t('Switch user')}
          </button>
        )}
        {/* Every phone picks its own language; cashiers too. */}
        <h3>🌐 {t('Language')}</h3>
        <LanguagePicker />

        {isOwner ? (
          <>
            <h3>☁️ {t('Online backup')}</h3>
            <OnlineSync />
            {loggedIn ? (
              <>
                <h3>{t('Your shop')}</h3>
                <ShopRow
                  icon="🏪"
                  label={t('Shop name and type')}
                  value={<ShopSummary />}
                  open={open === 'shop'}
                  onClick={() => toggle('shop')}
                />
                {open === 'shop' && <ShopSettings />}
                <ShopRow
                  icon="💱"
                  label={t('Money and payments')}
                  value={<MoneySummary />}
                  open={open === 'money'}
                  onClick={() => toggle('money')}
                />
                {open === 'money' && <MoneySettings />}
                <ShopRow
                  icon="👥"
                  label={t('Staff')}
                  value={<StaffSummary />}
                  open={open === 'staff'}
                  onClick={() => toggle('staff')}
                />
                {open === 'staff' && <StaffSettings />}
                <ShopRow
                  icon="🧾"
                  label={t('Receipts')}
                  value={<ReceiptSummary />}
                  open={open === 'receipts'}
                  onClick={() => toggle('receipts')}
                />
                {open === 'receipts' && <ReceiptSettingsPanel />}
                {restaurant && (
                  <>
                    <ShopRow
                      icon="🍽️"
                      label={t('Restaurant demo')}
                      value={hasRestaurantDemo() ? t('Demo data is in · remove it') : t('Fill the restaurant with demo data')}
                      open={open === 'restaurantDemo'}
                      onClick={() => toggle('restaurantDemo')}
                    />
                    {open === 'restaurantDemo' && <RestaurantDemo />}
                  </>
                )}
                {/* Only while this phone still has the demo. In a real shop this
                    button would delete every real sale, online too. */}
                {!demoWasCleared() && (
                  <>
                    <ShopRow
                      icon="🧪"
                      label={t('Demo data')}
                      value={t('Clear demo sales')}
                      open={open === 'demo'}
                      onClick={() => toggle('demo')}
                    />
                    {open === 'demo' && <DemoData />}
                  </>
                )}
              </>
            ) : (
              <p className="locked-note">🔒 {t('Shop name and staff are inside, after you log in.')}</p>
            )}
          </>
        ) : (
          <>
            <p className="sheet-note">{t('Shop settings, staff and profit are only for the owner.')}</p>
            {workerPhone && (
              <>
                <h3>☁️ {t('Online backup')}</h3>
                <OnlineSync />
              </>
            )}
          </>
        )}
      </div>

      {/* Bottom of More: the app's icon and name, the small Geeldoon logo, and who owns the app. */}
      <footer className="made-by">
        <span className="made-by-app">
          <img src="/icon-192.png" alt="" />
          <Wordmark small />
        </span>
        <img className="made-by-company" src="/geeldoon-logo.png" alt="Geeldoon" />
        <Copyright />
        <button type="button" className="link-button credits-link" onClick={() => setCredits(true)}>
          📷 {t('Photo credits')}
        </button>
        {/* When this copy of the app was made, to see if a phone has the newest. */}
        <small className="app-version">{t('Version {date}', { date: APP_VERSION })}</small>
        <UpdateCheck />
      </footer>

      {switching && <SwitchUserSheet onClose={() => setSwitching(false)} />}
      {credits && <PhotoCredits onClose={() => setCredits(false)} />}
    </div>
  );
}

// "Check for update" under the version: loads a newer version if there is one.
function UpdateCheck() {
  const [state, setState] = useState<'idle' | 'checking' | 'newest' | 'offline' | 'updating'>('idle');
  return (
    <button
      type="button"
      className="link-button credits-link"
      disabled={state === 'checking' || state === 'updating'}
      onClick={async () => {
        setState('checking');
        setState(await checkForUpdate());
      }}
    >
      {state === 'checking'
        ? t('Checking…')
        : state === 'updating'
          ? t('Updating…')
          : state === 'newest'
            ? t('You have the newest version ✓')
            : state === 'offline'
              ? t('No internet. Try again later.')
              : `🔄 ${t('Check for update')}`}
    </button>
  );
}

// ---- A row under "Your shop": tap it to open or close what is inside ----
function ShopRow(props: { icon: string; label: string; value: ReactNode; open: boolean; onClick: () => void }) {
  // What is inside opens under the row. For a row low on the screen that was
  // behind the bottom menu, so the tap seemed to do nothing. And when a long one
  // above closed at the same time, the row jumped away: bring it to the top.
  const row = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!props.open || !row.current) return;
    const { top, bottom } = row.current.getBoundingClientRect();
    if (top < 0 || bottom > window.innerHeight / 2) row.current.scrollIntoView({ block: 'start' });
  }, [props.open]);
  return (
    <button ref={row} className={`shop-row${props.open ? ' open' : ''}`} onClick={props.onClick}>
      <span className="shop-row-icon">{props.icon}</span>
      <span className="shop-row-text">
        <small>{props.label}</small>
        <strong>{props.value}</strong>
      </span>
      <span className="shop-row-arrow">›</span>
    </button>
  );
}

// A meat shop is a shop that shows only meat and milk (lib/meat.ts).
type ShopKind = BusinessType | 'meat';
const kindOf = (shop: Shop | undefined): ShopKind =>
  shop?.business_type === 'restaurant' ? 'restaurant' : hasMeatMarks(readJson<string[]>(shop?.categories, [])) ? 'meat' : 'shop';

// "My Shop · Shop"
function ShopSummary() {
  const { data } = useQuery<Shop>('SELECT * FROM shops ORDER BY id = ? DESC LIMIT 1', [shopId()]);
  const kind = kindOf(data[0]);
  const type = kind === 'restaurant' ? t('Restaurant') : kind === 'meat' ? t('Meat shop') : t('Shop');
  return <>{data[0] ? `${data[0].name} · ${type}` : '…'}</>;
}

// "Owner, Amina"
function StaffSummary() {
  const { data, isLoading } = useQuery<{ name: string | null }>(
    'SELECT name FROM staff WHERE removed_at IS NULL ORDER BY role DESC, name',
  );
  return <>{isLoading ? '…' : data.map((s) => staffName(s.name)).join(', ')}</>;
}

// ---- Shop name and type (the money is in MoneySettings) ----
function ShopSettings() {
  const { data: shops } = useQuery<Shop>(
    // The current shop first (right after logging in, the phone's old shop row
    // is still there for a moment, until the online one arrives).
    'SELECT * FROM shops ORDER BY id = ? DESC LIMIT 1',
    [shopId()],
  );
  const shop = shops[0];
  const [name, setName] = useState('');
  const [type, setType] = useState<ShopKind>('shop');
  const [saved, setSaved] = useState(false);

  // Fill the boxes once the shop row has loaded (not over what the owner
  // already typed or picked while it was loading).
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (shop && !touched) {
      setName(shop.name ?? '');
      setType(kindOf(shop));
    }
  }, [shop?.id]);

  // Tables still waiting to pay: a shop has no list of them, so they would
  // be forgotten. They are paid or cancelled first.
  const { data: openRows } = useQuery<{ n: number }>("SELECT count(*) AS n FROM orders WHERE status = 'open'");
  const unpaid = shop?.business_type === 'restaurant' && type !== 'restaurant' ? (openRows[0]?.n ?? 0) : 0;

  async function save() {
    const newName = name.trim() || t('My Shop');
    await saveShop(newName);
    setName(newName); // an empty box shows the name it was given
    const before = kindOf(shop);
    if (type !== before) {
      if (type === 'restaurant' || before === 'restaurant') await setBusinessType(type === 'restaurant' ? 'restaurant' : 'shop');
      if (type !== 'restaurant') await setMeatShop(type === 'meat');
    }
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <>
      <div className="card form settings-card">
        <label>
          {t('Shop name')}
          <input value={name} onChange={(e) => { setTouched(true); setName(e.target.value); }} />
        </label>
        <label>
          {t('Business type')}
          <select value={type} onChange={(e) => { setTouched(true); setType(e.target.value as ShopKind); }}>
            <option value="shop">🛒 {t('Shop')}</option>
            <option value="meat">{t('Meat shop')}</option>
            <option value="restaurant">🍽️ {t('Restaurant')}</option>
          </select>
        </label>
        {type === 'meat' && (
          // The list above can only hold letters, so the picture is here.
          <div className="meat-note">
            <span className="business-icon"><img src={meatPhoto} alt="" /></span>
            <p className="sheet-note">{t('A meat shop only shows meat and milk, sold by kg, litre or piece.')}</p>
          </div>
        )}
        <p className="sheet-note">{t('A restaurant gets a Menu in place of Stock, and food can be sold by ¼, ½ or ¾ plate. Sales and credit stay.')}</p>
        {unpaid > 0 && (
          <p className="form-warning">
            {tn(unpaid, '1 order is waiting to pay. Take the money or cancel it first.', '{n} orders are waiting to pay. Take the money or cancel them first.')}
          </p>
        )}
        <button className="secondary-button" onClick={save} disabled={unpaid > 0}>
          {saved ? t('Saved ✓') : t('Save')}
        </button>
      </div>
    </>
  );
}

// ---- Staff and PINs ----
function StaffSettings() {
  const { data: everyone } = useQuery<Staff>('SELECT * FROM staff WHERE removed_at IS NULL ORDER BY role DESC, name');
  const waiting = useWaitingRows('staff'); // added or changed here, not online yet
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [email, setEmail] = useState('');
  const [pinFor, setPinFor] = useState<Staff | null>(null);
  const [newPin, setNewPin] = useState('');
  const [emailFor, setEmailFor] = useState<Staff | null>(null);
  const [newEmail, setNewEmail] = useState('');

  const adding = useBusy(); // a double tap must not add the worker twice
  const add = () =>
    adding.run(async () => {
      await addStaff(name.trim(), 'cashier', pin, email);
      setName('');
      setPin('');
      setEmail('');
    });

  async function saveEmail() {
    if (!emailFor) return;
    await setStaffEmail(emailFor.id, newEmail);
    setEmailFor(null);
    setNewEmail('');
  }

  const looksLikeEmail = (v: string) => v.trim() === '' || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.trim());
  // The email typed in the name box: the worker then had no email, and could not log in.
  const nameIsEmail = name.includes('@');
  // Two workers can't have the same email (online refuses the second one).
  const emailTaken = (v: string, exceptId = '') =>
    v.trim() !== '' && everyone.some((s) => s.id !== exceptId && s.email?.toLowerCase() === v.trim().toLowerCase());
  const takenNote = <p className="form-warning">{t('Another worker already has this email.')}</p>;

  async function savePin() {
    if (!pinFor) return;
    await setStaffPin(pinFor.id, newPin);
    setPinFor(null);
    setNewPin('');
  }

  const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);

  // Workers on this phone, but no PIN on the owner: any of them can tap
  // Switch user → Owner and see profit, change prices or remove staff.
  const ownerOpen = everyone.some((s) => s.role === 'owner' && !s.pin_hash) && everyone.some((s) => s.role !== 'owner');

  return (
    <>
      {ownerOpen && (
        <p className="form-warning">
          {t('The owner has no PIN, so any worker can switch to Owner on this phone. Tap Set PIN next to Owner.')}
        </p>
      )}
      <div className="card">
        {everyone.map((s) => (
          <div className="history-row" key={s.id}>
            <span>
              <strong>
                {staffName(s.name)} {s.pin_hash ? '🔒' : ''}
              </strong>
              <small>{s.role === 'owner' ? t('Owner: sees everything') : t('Cashier: sells, no profit or settings')}</small>
              {s.email && (
                <small>
                  📱 {s.email} · {s.user_id ? t('logged in on own phone') : t('not logged in yet')}
                </small>
              )}
              {s.role !== 'owner' && !s.email && isOnlineShop() && <small>{t('No email: can’t log in on their own phone. Tap Email to add it.')}</small>}
              {/* Before, only "not logged in yet": the worker was told "not in a shop" and nobody knew why. */}
              {s.email && !s.user_id && isOnlineShop() && waiting.has(s.id) && (
                <small className="c-neg">
                  ⏳ {t('Not online yet: this worker can’t log in until this phone has internet and sends the change.')}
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
                  {t('Email')}
                </button>
              )}
              <button
                className="link-button"
                onClick={() => {
                  setPinFor(s);
                  setNewPin(''); // not the numbers typed for someone else
                }}
              >
                {s.pin_hash ? 'PIN' : t('Set PIN')}
              </button>
              {s.role !== 'owner' && (
                <button
                  className="link-button danger"
                  onClick={() => {
                    const ask = t('Remove {name}? They can no longer use the app. Their past sales keep their name.', { name: s.name ?? '' });
                    if (window.confirm(ask)) removeStaff(s.id);
                  }}
                >
                  {t('Remove')}
                </button>
              )}
            </span>
          </div>
        ))}

        {pinFor && (
          <form
            key={pinFor.id}
            ref={showIt}
            className="count-row inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              void savePin();
            }}
          >
            <input
              type="password"
              inputMode="numeric"
              placeholder={t('New PIN for {name}', { name: staffName(pinFor.name) })}
              value={newPin}
              onChange={(e) => setNewPin(digits(e.target.value))}
              autoFocus
            />
            <button className="secondary-button" type="submit" disabled={newPin.length < 4}>
              {t('Save')}
            </button>
          </form>
        )}

        {emailFor && (
          <form
            key={emailFor.id}
            ref={showIt}
            className="count-row inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              void saveEmail();
            }}
          >
            <input
              type="email"
              placeholder={t('Email for {name}', { name: emailFor.name ?? '' })}
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              autoFocus
            />
            <button
              className="secondary-button"
              type="submit"
              disabled={!looksLikeEmail(newEmail) || emailTaken(newEmail, emailFor.id)}
            >
              {t('Save')}
            </button>
          </form>
        )}
        {emailFor && emailTaken(newEmail, emailFor.id) && takenNote}

        <p className="sheet-note">{isPlateMode() ? t('Add a waiter or cashier (PIN of 4 to 6 numbers):') : t('Add a cashier (PIN of 4 to 6 numbers):')}</p>
        <div className="count-row inline-form">
          <input placeholder={t('Name')} value={name} onChange={(e) => setName(e.target.value)} />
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
            disabled={name.trim() === '' || nameIsEmail || pin.length < 4 || !looksLikeEmail(email) || emailTaken(email) || adding.busy}
            onClick={add}
          >
            {t('Add')}
          </button>
        </div>
        <div className="count-row inline-form">
          <input
            type="email"
            placeholder={t('Their email (optional)')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        {nameIsEmail && <p className="form-warning">{t('This is an email. Type the worker’s name in the first box, and the email in the box under it.')}</p>}
        {emailTaken(email) && takenNote}
        <p className="sheet-note">
          {t(
            'The PIN is only for “Switch user” on this phone. With an email, the worker can use their own phone: they open the app, tap Log in, type that same email and a new password they choose (not the PIN), then tap “Make your login”. They join this shop as a cashier. Removing them here takes their access away.',
          )}
        </p>
      </div>
    </>
  );
}

// ---- Restaurant demo data: fill, and take out again ----
function RestaurantDemo() {
  const [filled, setFilled] = useState(hasRestaurantDemo);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');

  async function fill() {
    setBusy(true);
    await fillRestaurantDemo();
    setFilled(true);
    setBusy(false);
    setDone(t('Demo data added. Look at Sell, Credit, Menu and Report.'));
  }
  async function remove() {
    if (!window.confirm(t('Remove all the demo orders, bills, dishes, clients and expenses? Your own data stays.'))) return;
    setBusy(true);
    await removeRestaurantDemo();
    setFilled(false);
    setBusy(false);
    setDone(t('Demo data removed.'));
  }

  return (
    <div className="card settings-card">
      <p className="sheet-note">
        {filled
          ? t('The demo data is in. Remove it before you use the app for real. Only the demo rows are deleted, never your own.')
          : t('Adds a full menu, waiters, regular clients, two weeks of bills (some on credit) and money spent, to show owners how it works. You can remove it again here.')}
      </p>
      {done && <p className="good-text">✓ {done}</p>}
      {filled ? (
        <button className="danger-button" disabled={busy} onClick={remove}>
          {busy ? t('Saving…') : t('Remove demo data')}
        </button>
      ) : (
        <button className="primary-button" disabled={busy} onClick={fill}>
          {busy ? t('Saving…') : `🧪 ${t('Fill with demo data')}`}
        </button>
      )}
    </div>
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
      <div className="card settings-card">
        {done ? (
          <p className="sheet-note">{t('Demo data cleared. The app is ready for your real shop.')}</p>
        ) : !confirming ? (
          <>
            <p className="sheet-note">
              {t('Remove the fake sales, clients, credit book and stock history before you use the app for real.')}
            </p>
            <button className="danger-button" onClick={() => setConfirming(true)}>
              {t('Clear demo data')}
            </button>
          </>
        ) : (
          <>
            <p className="sheet-note">
              <strong>{t("This can't be undone.")}</strong>{' '}
              {t('All sales, clients, the credit book and stock history on this phone will be deleted. Shop name and staff stay.')}
            </p>
            <label className="check-row">
              <input type="checkbox" checked={alsoProducts} onChange={(e) => setAlsoProducts(e.target.checked)} />
              {t('Also delete the demo products')}
            </label>
            <div className="count-row">
              <button className="link-button" onClick={() => setConfirming(false)}>
                {t('Cancel')}
              </button>
              <button className="danger-button" onClick={clear}>
                {t('Yes, delete it')}
              </button>
            </div>
          </>
        )}
      </div>
    </>
  );
}
