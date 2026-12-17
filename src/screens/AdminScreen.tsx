import { useEffect, useState } from 'react';
import { adminAction, adminSetPassword, adminShops, REMIND_DAYS, type AdminShop } from '../access/access';
import { formatDay } from '../lib/dates';

// The MarketPro admin page (only for logins in the app_admins table online).
// Approve new shops, and add a month when a shop pays.
const DAY = 24 * 60 * 60 * 1000;

export function AdminScreen({ onClose }: { onClose: () => void }) {
  const [shops, setShops] = useState<AdminShop[] | null>(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');

  async function load() {
    try {
      setShops(await adminShops());
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  useEffect(() => {
    load();
  }, []);

  async function act(action: 'approve' | 'reject' | 'add_month' | 'lock', shop: AdminShop) {
    if (action === 'lock' && !confirm(`Lock ${shop.name} now?`)) return;
    if (action === 'reject' && !confirm(`Say no to ${shop.name}?`)) return;
    setBusyId(shop.shop_id);
    try {
      await adminAction(action, shop.shop_id);
      await load();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusyId('');
  }

  const now = Date.now();
  const left = (s: AdminShop) => (s.paid_until ? new Date(s.paid_until).getTime() - now : 0);
  const list = shops ?? [];
  const waiting = list.filter((s) => !s.approved_at && !s.rejected);
  const rejected = list.filter((s) => !s.approved_at && s.rejected);
  const approved = list.filter((s) => s.approved_at);
  const locked = approved.filter((s) => left(s) <= 0);
  const ending = approved.filter((s) => left(s) > 0 && left(s) <= REMIND_DAYS * DAY).sort((a, b) => left(a) - left(b));
  const using = approved.filter((s) => left(s) > REMIND_DAYS * DAY).sort((a, b) => left(a) - left(b));

  const daysPill = (s: AdminShop, cls = '') => {
    const d = Math.ceil(left(s) / DAY);
    return <span className={`pill ${cls}`}>{d === 1 ? '1 day' : `${d} days`}</span>;
  };
  const plan = (s: AdminShop) => (s.last_paid_at ? 'Paid' : 'Free month');

  return (
    <div className="screen">
      <header className="sell-header">
        <button className="admin-back" onClick={onClose}>
          ‹ Back
        </button>
        <h1>MarketPro shops</h1>
        <p>Admin · only you can see this</p>
        <div className="today">
          <div>
            <small>Waiting</small>
            <strong>{waiting.length}</strong>
          </div>
          <div>
            <small>Using</small>
            <strong>{ending.length + using.length}</strong>
          </div>
          <div>
            <small>Locked</small>
            <strong>{locked.length}</strong>
          </div>
        </div>
      </header>

      <div className="report">
        {error && <p className="error-text">{error}</p>}
        {!shops && !error && <p className="empty">Loading…</p>}
        {shops && shops.length === 0 && <p className="empty">No shops yet.</p>}

        <NewPasswordCard />

        {waiting.length > 0 && <h3>⏳ Waiting for approval</h3>}
        {waiting.map((s) => (
          <ShopCard key={s.shop_id} shop={s} line={contact(s)} pill={<span className="pill grey">{formatDay(new Date(s.created_at))}</span>}>
            <button className="admin-btn go" disabled={busyId === s.shop_id} onClick={() => act('approve', s)}>
              Approve · start free month
            </button>
            <button className="admin-btn no" disabled={busyId === s.shop_id} onClick={() => act('reject', s)}>
              No
            </button>
          </ShopCard>
        ))}

        {ending.length > 0 && <h3>⚠️ Ending soon</h3>}
        {ending.map((s) => (
          <ShopCard key={s.shop_id} shop={s} line={`${plan(s)} · ends ${formatDay(new Date(s.paid_until!))}`} pill={daysPill(s, 'amber')}>
            <button className="admin-btn go" disabled={busyId === s.shop_id} onClick={() => act('add_month', s)}>
              Paid · +1 month
            </button>
            <button className="admin-btn plain" disabled={busyId === s.shop_id} onClick={() => act('lock', s)}>
              Lock now
            </button>
          </ShopCard>
        ))}

        {locked.length > 0 && <h3>🔒 Locked</h3>}
        {locked.map((s) => (
          <ShopCard key={s.shop_id} shop={s} line={`Ended ${formatDay(new Date(s.paid_until!))}`} pill={<span className="pill red">Locked</span>}>
            <button className="admin-btn go" disabled={busyId === s.shop_id} onClick={() => act('add_month', s)}>
              Paid · +1 month
            </button>
          </ShopCard>
        ))}

        {using.length > 0 && <h3>✅ Using the app</h3>}
        {using.map((s) => (
          <ShopCard key={s.shop_id} shop={s} line={`${plan(s)} · until ${formatDay(new Date(s.paid_until!))}`} pill={daysPill(s)}>
            <button className="admin-btn go light" disabled={busyId === s.shop_id} onClick={() => act('add_month', s)}>
              Paid · +1 month
            </button>
            <button className="admin-btn plain" disabled={busyId === s.shop_id} onClick={() => act('lock', s)}>
              Lock now
            </button>
          </ShopCard>
        ))}

        {rejected.length > 0 && <h3>🚫 Said no</h3>}
        {rejected.map((s) => (
          <ShopCard key={s.shop_id} shop={s} line={contact(s)} pill={<span className="pill grey">No</span>}>
            <button className="admin-btn go light" disabled={busyId === s.shop_id} onClick={() => act('approve', s)}>
              Approve after all
            </button>
          </ShopCard>
        ))}
      </div>
    </div>
  );
}

function contact(s: AdminShop) {
  return [s.owner_email, s.phone].filter(Boolean).join(' · ');
}

function ShopCard(props: { shop: AdminShop; line: string; pill: React.ReactNode; children: React.ReactNode }) {
  const { shop } = props;
  return (
    <div className="card admin-shop">
      <div className="admin-shop-top">
        <div>
          <strong>{shop.name}</strong>
          <small>{props.line}</small>
          {shop.approved_at && <small>{contact(shop)}</small>}
        </div>
        {props.pill}
      </div>
      <div className="admin-shop-buttons">{props.children}</div>
    </div>
  );
}

// "New password for a login": when someone forgot their password and the
// email doesn't come. You choose the password and tell them on WhatsApp.
function NewPasswordCard() {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [good, setGood] = useState(false);
  async function save() {
    setBusy(true);
    setMessage('');
    try {
      await adminSetPassword(email, password);
      setMessage(`✅ Done. ${email.trim()} can now log in with the new password.`);
      setGood(true);
      setPassword('');
    } catch (e) {
      setMessage((e as Error).message);
      setGood(false);
    }
    setBusy(false);
  }
  if (!open) {
    return (
      <button className="outline-button" onClick={() => setOpen(true)}>
        🔑 New password for a login
      </button>
    );
  }
  return (
    <div className="card settings-card form">
      <strong className="login-title">🔑 New password for a login</strong>
      <p className="sheet-note">For a shop owner or worker who forgot their password. Then send it to them on WhatsApp.</p>
      <input type="email" placeholder="Their email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input
        placeholder="New password (6 or more letters)"
        autoComplete="off"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {message && <p className={good ? 'good-text' : 'error-text'}>{message}</p>}
      <button className="primary-button" disabled={!email.includes('@') || password.length < 6 || busy} onClick={save}>
        {busy ? 'Saving…' : 'Set password'}
      </button>
      <button className="link-button" onClick={() => setOpen(false)}>
        Close
      </button>
    </div>
  );
}
