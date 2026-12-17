import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@powersync/react';
import type { RestaurantTable, Shop, Staff } from '../db/schema';
import { CURRENCIES } from '../lib/money';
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
import { t } from '../i18n/i18n';
import { LanguagePicker } from '../i18n/LanguagePicker';
import { Copyright, Wordmark } from '../components/Wordmark';
import { fillRestaurantDemo, hasRestaurantDemo, removeRestaurantDemo } from '../restaurant/demoRestaurant';
import { addTable, removeTable, renameTable, setBusinessType, type BusinessType } from '../restaurant/restaurantActions';

// The More tab: who is using the app, shop settings, staff and demo data.
// A cashier only sees "Switch user"; the rest is for the owner.
type Row = 'shop' | 'staff' | 'demo' | 'tables' | 'restaurantDemo';
type Props = { restaurant?: boolean; onOpenCredit?: () => void };

export function MoreScreen({ restaurant = false, onOpenCredit }: Props) {
  const { staff: me, isOwner, workerPhone } = useSession();
  const [switching, setSwitching] = useState(false);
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
            name: me?.name ?? (workerPhone ? t('Worker') : t('Owner')),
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
        {/* A restaurant has no Credit tab: the credit book opens from here. */}
        {restaurant && (
          <button className="shop-row" onClick={onOpenCredit}>
            <span className="shop-row-icon">📒</span>
            <span className="shop-row-text">
              <small>{t('Credit')}</small>
              <strong>{t('Credit book: who owes you')}</strong>
            </span>
            <span className="shop-row-arrow">›</span>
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
                  label={t('Shop name and money')}
                  value={<ShopSummary />}
                  open={open === 'shop'}
                  onClick={() => toggle('shop')}
                />
                {open === 'shop' && <ShopSettings />}
                <ShopRow
                  icon="👥"
                  label={t('Staff')}
                  value={<StaffSummary />}
                  open={open === 'staff'}
                  onClick={() => toggle('staff')}
                />
                {open === 'staff' && <StaffSettings />}
                {restaurant && (
                  <>
                    <ShopRow
                      icon="🍽️"
                      label={t('Tables')}
                      value={<TablesSummary />}
                      open={open === 'tables'}
                      onClick={() => toggle('tables')}
                    />
                    {open === 'tables' && <TablesSettings />}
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
      </footer>

      {switching && <SwitchUserSheet onClose={() => setSwitching(false)} />}
    </div>
  );
}

// ---- A row under "Your shop": tap it to open or close what is inside ----
function ShopRow(props: { icon: string; label: string; value: ReactNode; open: boolean; onClick: () => void }) {
  return (
    <button className={`shop-row${props.open ? ' open' : ''}`} onClick={props.onClick}>
      <span className="shop-row-icon">{props.icon}</span>
      <span className="shop-row-text">
        <small>{props.label}</small>
        <strong>{props.value}</strong>
      </span>
      <span className="shop-row-arrow">›</span>
    </button>
  );
}

// "My Shop · UGX"
function ShopSummary() {
  const { data } = useQuery<Shop>('SELECT * FROM shops ORDER BY id = ? DESC LIMIT 1', [shopId()]);
  const type = data[0]?.business_type === 'restaurant' ? t('Restaurant') : t('Shop');
  return <>{data[0] ? `${data[0].name} · ${data[0].currency} · ${type}` : '…'}</>;
}

// "Owner, Amina"
function StaffSummary() {
  const { data } = useQuery<{ names: string | null }>(
    "SELECT group_concat(name, ', ') AS names FROM (SELECT name FROM staff ORDER BY role DESC, name)",
  );
  return <>{data[0]?.names ?? '…'}</>;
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
  const [type, setType] = useState<BusinessType>('shop');
  const [saved, setSaved] = useState(false);

  // Fill the boxes once the shop row has loaded.
  useEffect(() => {
    if (shop) {
      setName(shop.name ?? '');
      setCurrency(shop.currency ?? 'UGX');
      setType(shop.business_type === 'restaurant' ? 'restaurant' : 'shop');
    }
  }, [shop?.id]);

  async function save() {
    await saveShop(name.trim() || t('My Shop'), currency);
    if (type !== (shop?.business_type === 'restaurant' ? 'restaurant' : 'shop')) await setBusinessType(type);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  }

  return (
    <>
      <div className="card form settings-card">
        <label>
          {t('Shop name')}
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {t('Currency')}
          <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          {t('Business type')}
          <select value={type} onChange={(e) => setType(e.target.value as BusinessType)}>
            <option value="shop">🛒 {t('Shop')}</option>
            <option value="restaurant">🍽️ {t('Restaurant')}</option>
          </select>
        </label>
        <p className="sheet-note">{t('A restaurant gets Tables, Kitchen and Menu instead of Sell and Stock. Sales and credit stay.')}</p>
        <button className="secondary-button" onClick={save}>
          {saved ? t('Saved ✓') : t('Save')}
        </button>
      </div>
    </>
  );
}

// "8 tables"
function TablesSummary() {
  const { data } = useQuery<{ n: number }>('SELECT count(*) AS n FROM restaurant_tables');
  return <>{t('{n} tables', { n: data[0]?.n ?? 0 })}</>;
}

// ---- Restaurant tables: add, rename, remove ----
function TablesSettings() {
  const { data: tables } = useQuery<RestaurantTable>('SELECT * FROM restaurant_tables ORDER BY sort, name');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');

  async function add() {
    await addTable(name.trim() || String(tables.length + 1));
    setName('');
  }
  async function remove(tb: RestaurantTable) {
    if (!(await removeTable(tb.id))) setNote(t('Table {name} has an open order. Pay or close it first.', { name: tb.name ?? '' }));
  }

  return (
    <div className="card settings-card">
      {tables.map((tb) => (
        <div className="table-setting-row" key={tb.id}>
          <input
            className="table-name-input"
            defaultValue={tb.name ?? ''}
            aria-label={t('Table name')}
            onBlur={(e) => e.target.value.trim() && e.target.value !== tb.name && renameTable(tb.id, e.target.value.trim())}
          />
          <button className="link-button danger" onClick={() => remove(tb)}>
            {t('Remove')}
          </button>
        </div>
      ))}
      {note && <p className="error-text">{note}</p>}
      <div className="count-row">
        <input placeholder={t('New table name (e.g. 9 or Family)')} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="secondary-button" onClick={add}>
          ＋ {t('Add table')}
        </button>
      </div>
    </div>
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
      <div className="card">
        {everyone.map((s) => (
          <div className="history-row" key={s.id}>
            <span>
              <strong>
                {s.name} {s.pin_hash ? '🔒' : ''}
              </strong>
              <small>{s.role === 'owner' ? t('Owner: sees everything') : t('Cashier: sells, no profit or settings')}</small>
              {s.email && (
                <small>
                  📱 {s.email} · {s.user_id ? t('logged in on own phone') : t('not logged in yet')}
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
              <button className="link-button" onClick={() => setPinFor(s)}>
                {s.pin_hash ? 'PIN' : t('Set PIN')}
              </button>
              {s.role !== 'owner' && (
                <button className="link-button danger" onClick={() => removeStaff(s.id)}>
                  {t('Remove')}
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
              placeholder={t('New PIN for {name}', { name: pinFor.name ?? '' })}
              value={newPin}
              onChange={(e) => setNewPin(digits(e.target.value))}
              autoFocus
            />
            <button className="secondary-button" disabled={newPin.length < 4} onClick={savePin}>
              {t('Save')}
            </button>
          </div>
        )}

        {emailFor && (
          <div className="count-row inline-form">
            <input
              type="email"
              placeholder={t('Email for {name}', { name: emailFor.name ?? '' })}
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              autoFocus
            />
            <button className="secondary-button" disabled={!looksLikeEmail(newEmail)} onClick={saveEmail}>
              {t('Save')}
            </button>
          </div>
        )}

        <p className="sheet-note">{t('Add a cashier (PIN of 4 to 6 numbers):')}</p>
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
            disabled={name.trim() === '' || pin.length < 4 || !looksLikeEmail(email)}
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
        <p className="sheet-note">
          {t(
            'With an email, the worker can use their own phone: they open the app, go to More → Online backup and make an account with that same email. They join this shop as a cashier. This needs Online backup turned on here. Removing them here takes their access away.',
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
    setDone(t('Demo data added. Look at Tables, Kitchen, Menu and Report.'));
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
          : t('Adds a full menu, busy tables, orders in the kitchen, takeaways, deliveries and two weeks of bills, to show owners how it works. You can remove it again here.')}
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
