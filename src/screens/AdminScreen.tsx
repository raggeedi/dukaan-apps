import { useEffect, useState, useRef } from 'react';
import { adminAction, adminAppErrors, adminBarcodeNames, adminSetBarcodeName, adminSetPassword, adminShops, REMIND_DAYS, type AdminBarcodeName, type AdminShop, type AppError } from '../access/access';
import { formatDay } from '../lib/dates';
import { errorText, t, tn } from '../i18n/i18n';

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
      setError(errorText((e as Error).message));
    }
  }
  useEffect(() => {
    load();
  }, []);

  // One action at a time: a double tap on "Paid · +1 month" added two months.
  const acting = useRef(false);
  async function act(action: 'approve' | 'reject' | 'add_month' | 'lock', shop: AdminShop) {
    if (acting.current) return;
    if (action === 'lock' && !confirm(t('Lock {name} now?', { name: shop.name }))) return;
    if (action === 'reject' && !confirm(t('Say no to {name}?', { name: shop.name }))) return;
    acting.current = true;
    setBusyId(shop.shop_id);
    try {
      await adminAction(action, shop.shop_id);
      await load();
    } catch (e) {
      setError(errorText((e as Error).message));
    }
    acting.current = false;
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
    return <span className={`pill ${cls}`}>{tn(d, '1 day', '{n} days')}</span>;
  };
  const plan = (s: AdminShop) => (s.last_paid_at ? t('Paid') : t('Free month'));

  return (
    <div className="screen">
      <header className="sell-header">
        <button className="admin-back" onClick={onClose}>
          ‹ {t('Back')}
        </button>
        <h1>{t('MarketPro shops')}</h1>
        <p>{t('Admin · only you can see this')}</p>
        <div className="today">
          <div>
            <small>{t('Waiting')}</small>
            <strong>{waiting.length}</strong>
          </div>
          <div>
            <small>{t('Using')}</small>
            <strong>{ending.length + using.length}</strong>
          </div>
          <div>
            <small>{t('Locked')}</small>
            <strong>{locked.length}</strong>
          </div>
        </div>
      </header>

      <div className="report">
        {error && <p className="error-text">{error}</p>}
        {!shops && !error && <p className="empty">{t('Loading…')}</p>}
        {shops && shops.length === 0 && <p className="empty">{t('No shops yet.')}</p>}

        <NewPasswordCard />
        <AppErrorsCard />
        <BarcodeNamesCard />

        {waiting.length > 0 && <h3>⏳ {t('Waiting for approval')}</h3>}
        {waiting.map((s) => (
          <ShopCard key={s.shop_id} shop={s} line={contact(s)} pill={<span className="pill grey">{formatDay(new Date(s.created_at))}</span>}>
            <button className="admin-btn go" disabled={busyId === s.shop_id} onClick={() => act('approve', s)}>
              {t('Approve · start free month')}
            </button>
            <button className="admin-btn no" disabled={busyId === s.shop_id} onClick={() => act('reject', s)}>
              {t('No')}
            </button>
          </ShopCard>
        ))}

        {ending.length > 0 && <h3>⚠️ {t('Ending soon')}</h3>}
        {ending.map((s) => (
          <ShopCard key={s.shop_id} shop={s} line={`${plan(s)} · ${t('ends {day}', { day: formatDay(new Date(s.paid_until!)) })}`} pill={daysPill(s, 'amber')}>
            <button className="admin-btn go" disabled={busyId === s.shop_id} onClick={() => act('add_month', s)}>
              {t('Paid · +1 month')}
            </button>
            <button className="admin-btn plain" disabled={busyId === s.shop_id} onClick={() => act('lock', s)}>
              {t('Lock now')}
            </button>
          </ShopCard>
        ))}

        {locked.length > 0 && <h3>🔒 {t('Locked')}</h3>}
        {locked.map((s) => (
          <ShopCard key={s.shop_id} shop={s} line={t('Ended {day}', { day: formatDay(new Date(s.paid_until!)) })} pill={<span className="pill red">{t('Locked')}</span>}>
            <button className="admin-btn go" disabled={busyId === s.shop_id} onClick={() => act('add_month', s)}>
              {t('Paid · +1 month')}
            </button>
          </ShopCard>
        ))}

        {using.length > 0 && <h3>✅ {t('Using the app')}</h3>}
        {using.map((s) => (
          <ShopCard key={s.shop_id} shop={s} line={`${plan(s)} · ${t('until {day}', { day: formatDay(new Date(s.paid_until!)) })}`} pill={daysPill(s)}>
            <button className="admin-btn go light" disabled={busyId === s.shop_id} onClick={() => act('add_month', s)}>
              {t('Paid · +1 month')}
            </button>
            <button className="admin-btn plain" disabled={busyId === s.shop_id} onClick={() => act('lock', s)}>
              {t('Lock now')}
            </button>
          </ShopCard>
        ))}

        {rejected.length > 0 && <h3>🚫 {t('Said no')}</h3>}
        {rejected.map((s) => (
          <ShopCard key={s.shop_id} shop={s} line={contact(s)} pill={<span className="pill grey">{t('No')}</span>}>
            <button className="admin-btn go light" disabled={busyId === s.shop_id} onClick={() => act('approve', s)}>
              {t('Approve after all')}
            </button>
          </ShopCard>
        ))}
      </div>
    </div>
  );
}

function contact(s: AdminShop) {
  const type = s.business_type === 'restaurant' ? `🍽️ ${t('Restaurant')}` : `🛒 ${t('Shop')}`;
  return [type, s.owner_email, s.phone].filter(Boolean).join(' · ');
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
      setMessage(`✅ ${t('Done. {email} can now log in with the new password.', { email: email.trim() })}`);
      setGood(true);
      setPassword('');
    } catch (e) {
      setMessage(errorText((e as Error).message));
      setGood(false);
    }
    setBusy(false);
  }
  if (!open) {
    return (
      <button className="outline-button" onClick={() => setOpen(true)}>
        🔑 {t('New password for a login')}
      </button>
    );
  }
  return (
    <div className="card settings-card form">
      <strong className="login-title">🔑 {t('New password for a login')}</strong>
      <p className="sheet-note">{t('For a shop owner or worker who forgot their password. Then send it to them on WhatsApp.')}</p>
      <input type="email" placeholder={t('Their email')} value={email} onChange={(e) => setEmail(e.target.value)} />
      <input
        placeholder={t('New password (6 or more letters)')}
        autoComplete="off"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {message && <p className={good ? 'good-text' : 'error-text'}>{message}</p>}
      <button className="primary-button" disabled={!email.includes('@') || password.length < 6 || busy} onClick={save}>
        {busy ? t('Saving…') : t('Set password')}
      </button>
      <button className="link-button" onClick={() => setOpen(false)}>
        {t('Close')}
      </button>
    </div>
  );
}

// "Barcode names": the names shops share by barcode, newest first. Correct a
// wrong name or hide a rude one; every phone gets the change.
// Code: src/lib/barcodeNames.ts.
function BarcodeNamesCard() {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [list, setList] = useState<AdminBarcodeName[] | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(''); // the barcode of the open row
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      setList(await adminBarcodeNames(search.trim()));
      setError('');
    } catch (e) {
      setError(errorText((e as Error).message));
    }
  }
  async function save(row: AdminBarcodeName, newName: string, hidden: boolean) {
    setBusy(true);
    try {
      // The shops' own name again: no correction needed.
      await adminSetBarcodeName(row.barcode, newName.trim() === row.shop_name ? '' : newName.trim(), hidden);
      setEditing('');
      await load();
    } catch (e) {
      setError(errorText((e as Error).message));
    }
    setBusy(false);
  }

  if (!open) {
    return (
      <button
        className="outline-button"
        onClick={() => {
          setOpen(true);
          void load();
        }}
      >
        🏷️ {t('Barcode names')}
      </button>
    );
  }
  return (
    <div className="card settings-card form">
      <strong className="login-title">🏷️ {t('Barcode names')}</strong>
      <p className="sheet-note">{t('The names shops share by barcode. Correct a wrong name, or hide it from every shop.')}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <input type="search" placeholder={t('Name or barcode number')} value={search} onChange={(e) => setSearch(e.target.value)} />
      </form>
      {error && <p className="error-text">{error}</p>}
      {list?.length === 0 && <p className="sheet-note">{t('No names found.')}</p>}
      {list?.map((row) => (
        <div key={row.barcode}>
          <button
            className="client-row app-error"
            onClick={() => {
              setEditing(editing === row.barcode ? '' : row.barcode);
              setName(row.name);
            }}
          >
            <strong>{row.name}</strong>
            <span>
              {[
                row.barcode.replace(/^0{1,6}/, ''),
                tn(row.shops, '1 shop', '{n} shops'),
                row.fixed && t('Corrected by you'),
                row.hidden && `🚫 ${t('Hidden')}`,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </button>
          {editing === row.barcode && (
            <>
              <input aria-label={t('Name')} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
              <div className="admin-shop-buttons">
                <button className="admin-btn go" disabled={busy || !name.trim()} onClick={() => save(row, name, false)}>
                  {t('Save name')}
                </button>
                <button className="admin-btn plain" disabled={busy} onClick={() => save(row, row.fixed ? row.name : '', !row.hidden)}>
                  {row.hidden ? t('Show again') : t('Hide')}
                </button>
              </div>
            </>
          )}
        </div>
      ))}
      <button className="link-button" onClick={() => setOpen(false)}>
        {t('Close')}
      </button>
    </div>
  );
}

// "Problems from phones": errors the shops' phones sent in the last 7 days
// (a screen that crashed, a change Supabase refused...). The same error is
// shown once, with how many times and in which shops it happened.
// Code: src/lib/errorReports.ts.
type ErrorGroup = { message: string; kind: string; times: number; shops: Set<string>; last: string; versions: Set<string>; sample: AppError };

function AppErrorsCard() {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<AppError[] | null>(null);
  const [error, setError] = useState('');
  const [shown, setShown] = useState('');

  async function load() {
    setError('');
    try {
      setList(await adminAppErrors(7));
    } catch (e) {
      setError(errorText((e as Error).message));
    }
  }
  useEffect(() => {
    load();
  }, []);

  const groups = new Map<string, ErrorGroup>();
  for (const e of list ?? []) {
    const key = `${e.kind}|${e.message}`;
    const g = groups.get(key) ?? { message: e.message, kind: e.kind, times: 0, shops: new Set(), last: e.created_at, versions: new Set(), sample: e };
    g.times += e.times;
    g.shops.add(e.shop_name ?? t('Not logged in'));
    if (e.app_version) g.versions.add(e.app_version);
    groups.set(key, g);
  }
  const sorted = [...groups.values()].sort((a, b) => b.last.localeCompare(a.last));
  const total = sorted.reduce((n, g) => n + g.times, 0);

  if (!open) {
    return (
      <button className="outline-button" onClick={() => setOpen(true)}>
        🐞 {t('Problems from phones')} {list ? `· ${total}` : ''}
      </button>
    );
  }
  return (
    <div className="card settings-card form">
      <strong className="login-title">🐞 {t('Problems from phones')}</strong>
      <p className="sheet-note">{t('Errors the shops’ phones sent in the last 7 days. Send a screenshot of one to Claude to fix it.')}</p>
      {error && <p className="error-text">{error}</p>}
      {list && sorted.length === 0 && <p className="good-text">✅ {t('No problems in the last 7 days.')}</p>}
      {sorted.map((g) => {
        const key = `${g.kind}|${g.message}`;
        return (
          <button key={key} className="client-row app-error" onClick={() => setShown(shown === key ? '' : key)}>
            <strong>{g.message}</strong>
            <span>
              {tn(g.times, '1 time', '{n} times')} · {[...g.shops].join(', ')} · {formatDay(new Date(g.last))} · {g.kind}
            </span>
            {shown === key && (
              <pre className="app-error-detail">
                {[
                  `${t('App version')}: ${[...g.versions].join(', ') || '?'}`,
                  `${t('Screen')}: ${g.sample.page ?? '?'}`,
                  `${t('Phone')}: ${g.sample.user_agent ?? '?'}`,
                  '',
                  g.sample.stack ?? '',
                ].join('\n')}
              </pre>
            )}
          </button>
        );
      })}
      <button className="link-button" onClick={load}>
        {t('Refresh')}
      </button>
      <button className="link-button" onClick={() => setOpen(false)}>
        {t('Close')}
      </button>
    </div>
  );
}
