import { useEffect, useState } from 'react';
import { useQuery } from '@powersync/react';
import { MAX_MONEY, formatMoney } from '../lib/money';
import { createdSince, formatTime } from '../lib/dates';
import { Money } from '../components/MoneySign';
import { shownEmoji } from '../lib/emoji';
import { staffName } from '../lib/staffName';
import { foodName } from '../lib/foodNames';
import { ReceiptSheet } from '../receipts/ReceiptSheet';
import { receiptSettings } from '../receipts/receiptSettings';
import { isMeasuredUnit, lineTotal, measureNice, qtyNice } from '../lib/units';
import { stepFor, type CartLine } from '../cart/useCart';
import type { Product } from '../db/schema';
import { t, tn, type Text } from '../i18n/i18n';
import { useBusy } from '../lib/useBusy';
import {
  LATE_MINUTES,
  OrderClosedError,
  REMOVE_REASONS,
  addMore,
  cancelOrder,
  isTable,
  minutesSince,
  orderName,
  orderTotal,
  removeFromOrder,
  sameDish,
  saveOrder,
  tableLabel,
  timeMs,
  undoRemove,
  type DishLine,
  type OrderLine,
  type RemoveReason,
} from './orderActions';
import { reportError } from '../lib/errorReports';

// The screens of "pay later" (see orderActions.ts): the strip on the Sell
// screen, the sheet that saves an order, the Waiting to pay list, one order
// with its changes, and the sheets that take a dish off or cancel the order.

export type OpenOrder = {
  id: string;
  number: number | null;
  label: string | null;
  created_at: string;
  staff_name: string | null;
};

// "14 min", "3 h", "2 days": an order left from yesterday doesn't read "1500 min".
function waitText(mins: number) {
  if (mins < 120) return t('{n} min', { n: mins });
  const hours = Math.floor(mins / 60);
  return hours < 48 ? t('{n} h', { n: hours }) : t('{n} days', { n: Math.floor(hours / 24) });
}

// "Abdi · 14 min ago"
function takenText(o: OpenOrder, now: number) {
  const mins = minutesSince(o.created_at, now);
  const ago = mins < 1 ? t('just now') : t('{time} ago', { time: waitText(mins) });
  return `${o.staff_name ? staffName(o.staff_name) : t('Owner')} · ${ago}`;
}

// How much of a dish: "2×" for pieces, "½ plate" for food by the plate.
export function qtyText(qty: number, unit: string | null) {
  return isMeasuredUnit(unit) ? measureNice(qty, unit) : `${qtyNice(qty, unit)}×`;
}

// The clock for "14 min ago", moved on every 30 seconds.
function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

// Every open order with its dishes, oldest first. Shared by the strip, the
// list, the Report and the day's summary.
export function useOpenOrders() {
  const { data: orders } = useQuery<OpenOrder>(
    `SELECT o.id, o.number, o.label, o.created_at, st.name AS staff_name
     FROM orders o LEFT JOIN staff st ON st.id = o.staff_id
     WHERE o.status = 'open'
     ORDER BY datetime(o.created_at)`,
  );
  const { data: items } = useQuery<OrderLine>(
    `SELECT i.*, p.name, p.emoji, p.photo, p.unit
     FROM order_items i JOIN orders o ON o.id = i.order_id JOIN products p ON p.id = i.product_id
     WHERE o.status = 'open'
     ORDER BY datetime(i.created_at)`,
  );
  return orders.map((o) => {
    const rows = items.filter((i) => i.order_id === o.id);
    const mine = sameDish(rows);
    const live = mine.filter((i) => !i.removed_at);
    return {
      ...o,
      live,
      removed: mine.length - live.length,
      total: orderTotal(rows),
    };
  });
}

// ---------- On the Sell screen ----------

// "Waiting to pay · 3 orders" with each one, oldest first (swipe for more: with
// only the first three, a fourth order just saved was nowhere). Hidden when none.
export function WaitingStrip({ onOpenList, onOpenOrder }: { onOpenList: () => void; onOpenOrder: (id: string) => void }) {
  const orders = useOpenOrders();
  const now = useNow();
  if (orders.length === 0) return null;
  const total = orders.reduce((sum, o) => sum + o.total, 0);
  return (
    <div className="wait-strip">
      <button className="wait-strip-head" onClick={onOpenList}>
        <span>🕒 {tn(orders.length, 'Waiting to pay · {n} order', 'Waiting to pay · {n} orders')} · {formatMoney(total)}</span>
        <u>{t('See all')}</u>
      </button>
      <div className="wait-strip-list">
        {orders.map((o) => {
          const mins = minutesSince(o.created_at, now);
          return (
            <button key={o.id} className="wait-chip" onClick={() => onOpenOrder(o.id)}>
              <b>{orderName(o)}</b>
              <span>
                {formatMoney(o.total)} <i className={mins >= LATE_MINUTES ? 'late' : ''}>· {waitText(mins)}</i>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// "Save, pay later": who the order is for. A table number, or a few words.
export function SaveOrderSheet({
  lines,
  total,
  onSaved,
  onClose,
}: {
  lines: CartLine[];
  total: number;
  onSaved: (name: string) => void;
  onClose: () => void;
}) {
  const [table, setTable] = useState('');
  const [words, setWords] = useState('');
  const [error, setError] = useState('');
  // Tables that already have an order waiting.
  const { data: busy } = useQuery<{ label: string }>("SELECT label FROM orders WHERE status = 'open' AND label IS NOT NULL");
  const busyTables = new Set(busy.map((b) => tableLabel(b.label).toLowerCase()));
  // "4" or "Table 4" typed as words is table 4 too: one order per table.
  const label = tableLabel(words) || table;
  const taken = busyTables.has(label.toLowerCase());
  const saving = useBusy();
  const save = () =>
    saving.run(async () => {
      try {
        await saveOrder(lines, label);
        onSaved(orderName({ label, number: null }));
      } catch (e) {
        console.error('The order could not be saved:', e);
        reportError(e, 'error', 'Save order');
        setError(t('The order was not saved. Try again.'));
      }
    });

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{t('Save this order')}</h2>
          <button className="link-button" onClick={onClose}>{t('Cancel')}</button>
        </div>
        <p className="sheet-note">{t('The customer pays when the food has arrived.')}</p>
        <div className="order-summary">
          {lines.map((line) => (
            <div key={line.product.id}>
              <span>{qtyText(line.qty, line.product.unit)} {foodName(line.product.name)}</span>
              <span>{formatMoney(lineTotal(line.qty, line.product.price ?? 0))}</span>
            </div>
          ))}
          <div className="total">
            <span>{t('Total')}</span>
            <Money amount={total} size={16} />
          </div>
        </div>
        <h3>{t('Table')}</h3>
        <div className="table-grid">
          {Array.from({ length: 12 }, (_, i) => String(i + 1)).map((n) => (
            <button
              key={n}
              className={n === table && !words.trim() ? 'active' : busyTables.has(n) ? 'busy' : ''}
              disabled={busyTables.has(n)}
              onClick={() => {
                setTable(n);
                setWords('');
              }}
            >
              {n}
            </button>
          ))}
        </div>
        <h3>{t('Or write another table, who or where')}</h3>
        <input
          value={words}
          maxLength={40}
          placeholder={t('e.g. blue shirt, outside, Ahmed')}
          onChange={(e) => setWords(e.target.value)}
        />
        {taken && !saving.busy && <p className="form-warning">{t('{name} already has an order waiting. Open it to add dishes.', { name: orderName({ label, number: null }) })}</p>}
        {/* An order that is too much for one sale could never be paid. */}
        {total > MAX_MONEY && <p className="form-warning">{t('This is too much for one sale. Check how many.')}</p>}
        {error && <p className="sheet-note c-neg">{error}</p>}
        <button className="primary-button" disabled={!label || taken || total > MAX_MONEY || saving.busy} onClick={save}>
          {label ? t('Save · {name}', { name: orderName({ label, number: null }) }) : t('Pick a table or write a name')}
        </button>
      </div>
    </div>
  );
}

// ---------- Waiting to pay ----------

export function WaitingList({ onBack, onOpen, onPay }: { onBack: () => void; onOpen: (id: string) => void; onPay: (id: string) => void }) {
  const orders = useOpenOrders();
  const now = useNow();
  const total = orders.reduce((sum, o) => sum + o.total, 0);
  return (
    <div className="screen">
      <header className="sell-header page-header">
        <h1>
          <button className="back-button" onClick={onBack} aria-label={t('Back')}>‹</button>
          {t('Waiting to pay')}
        </h1>
        <p>
          {tn(orders.length, '{n} order', '{n} orders')} · {t('{money} not paid yet', { money: formatMoney(total) })}
        </p>
      </header>
      {orders.length === 0 && <p className="empty">{t('No orders waiting. Save one from the Sell screen with "Save, pay later".')}</p>}
      <div className="order-cards">
        {orders.map((o) => {
          const late = minutesSince(o.created_at, now) >= LATE_MINUTES;
          return (
            <div className="order-card" key={o.id}>
              <button className="order-card-top" onClick={() => onOpen(o.id)}>
                <span className="order-tag">{isTable(o.label) ? o.label : '👤'}</span>
                <span className="order-who">
                  <b>{orderName(o)}</b>
                  <small className={late ? 'late' : ''}>{takenText(o, now)}</small>
                </span>
                <Money amount={o.total} size={15} className="order-amount" />
              </button>
              <p className="order-items">
                {o.live.map((i) => `${qtyText(i.qty, i.unit)} ${foodName(i.name)}`).join(' · ')}
                {o.removed > 0 && ` · ${tn(o.removed, '{n} removed', '{n} removed')}`}
              </p>
              <div className="order-buttons">
                <button className="secondary-button" onClick={() => onOpen(o.id)}>✏️ {t('Edit')}</button>
                <button className="primary-button" disabled={o.total <= 0} onClick={() => onPay(o.id)}>{t('Pay')}</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------- One order ----------

const REASON_WORDS: Record<RemoveReason, { label: Text; note: Text; icon: string }> = {
  changed: { label: 'Changed his mind', note: 'Not made yet. Nothing lost.', icon: '🔄' },
  left: { label: 'Customer left', note: 'Left before it came', icon: '🚶' },
  mistake: { label: 'Wrong order (my mistake)', note: 'Written by mistake', icon: '✍️' },
  cooked: { label: 'Already cooked, not eaten', note: 'Shown to the owner as food lost', icon: '🍲' },
};
export const reasonLabel = (r: string) => (r in REASON_WORDS ? t(REASON_WORDS[r as RemoveReason].label) : r);

export function OrderScreen({
  orderId,
  onBack,
  onAddMore,
  onPay,
  onMessage,
}: {
  orderId: string;
  onBack: () => void;
  onAddMore: (order: { id: string; name: string }) => void;
  onPay: (id: string) => void;
  onMessage: (text: string) => void;
}) {
  const now = useNow();
  const { data: orders } = useQuery<OpenOrder & { status: string }>(
    `SELECT o.id, o.number, o.label, o.created_at, o.status, st.name AS staff_name
     FROM orders o LEFT JOIN staff st ON st.id = o.staff_id WHERE o.id = ?`,
    [orderId],
  );
  const { data: rows, isLoading } = useQuery<OrderLine>(
    `SELECT i.*, p.name, p.emoji, p.photo, p.unit
     FROM order_items i JOIN products p ON p.id = i.product_id
     WHERE i.order_id = ?
     ORDER BY i.removed_at IS NOT NULL, datetime(i.created_at)`,
    [orderId],
  );
  const [removing, setRemoving] = useState<{ item: DishLine<OrderLine>; qty: number } | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [showBill, setShowBill] = useState(false);
  const busy = useBusy();
  const order = orders[0];
  const items = sameDish(rows);

  // Paid or cancelled meanwhile (by another waiter): back to the list.
  const closed = order && order.status !== 'open';
  useEffect(() => {
    if (closed) {
      onMessage(t('This order is already paid or cancelled.'));
      onBack();
    }
  }, [closed]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!order) return null;
  const live = items.filter((i) => !i.removed_at);
  const removed = items.filter((i) => i.removed_at);
  const total = orderTotal(rows);
  const name = orderName(order);
  // A dish added later than the order was saved: "Added later".
  const addedLater = (i: OrderLine) => minutesSince(order.created_at, timeMs(i.created_at)) >= 2;

  const run = (work: () => Promise<void>) =>
    busy.run(async () => {
      try {
        await work();
      } catch (e) {
        if (e instanceof OrderClosedError) onMessage(t('This order is already paid or cancelled.'));
        else {
          console.error('The order could not be changed:', e);
          reportError(e, 'error', 'Change order');
          onMessage(t('The change was not saved. Try again.'));
        }
      }
    });

  return (
    <div className="screen order-screen">
      <header className="sell-header page-header">
        <h1>
          <button className="back-button" onClick={onBack} aria-label={t('Back')}>‹</button>
          {name}
        </h1>
        <p>{t('Taken by {who}', { who: takenText(order, now) })}</p>
      </header>

      <div className="card order-lines">
        {items.length === 0 && !isLoading && <p className="sheet-note">{t('No dishes on this order.')}</p>}
        {live.map((i) => {
          const step = stepFor({ unit: i.unit } as Product);
          return (
            <div className="order-line" key={i.id}>
              <DishPic item={i} />
              <span className="order-line-name">
                {foodName(i.name)}
                <small>{formatMoney(i.unit_price)}{isMeasuredUnit(i.unit) ? ` / ${t('plate')}` : ''}</small>
                {addedLater(i) && <em className="tag-new">{t('Added later')}</em>}
              </span>
              <div className="qty-controls">
                <button
                  onClick={() => setRemoving({ item: i, qty: Math.min(step, i.qty) })}
                  aria-label={t('Remove one')}
                >
                  −
                </button>
                <span>{isMeasuredUnit(i.unit) ? measureNice(i.qty).split(' ')[0] : qtyNice(i.qty, i.unit)}</span>
                <button onClick={() => run(() => addMore(i, step))} aria-label={t('Add one')}>+</button>
              </div>
              <span className="order-line-total">{formatMoney(lineTotal(i.qty, i.unit_price))}</span>
              <button className="remove-line" onClick={() => setRemoving({ item: i, qty: i.qty })} aria-label={t('Remove')}>
                ×
              </button>
            </div>
          );
        })}
        {removed.map((i) => (
          <div className="order-line gone" key={i.id}>
            <DishPic item={i} />
            <span className="order-line-name">
              <s>{qtyText(i.qty, i.unit)} {foodName(i.name)}</s>
              <em className="tag-why">{reasonLabel(i.removed_reason ?? '')}</em>
            </span>
            <button className="link-button" onClick={() => run(() => undoRemove(i))}>{t('Undo')}</button>
            <span className="order-line-total">{formatMoney(lineTotal(i.qty, i.unit_price))}</span>
          </div>
        ))}
      </div>

      <div className="order-actions">
        <button className="secondary-button" onClick={() => onAddMore({ id: order.id, name })}>
          ＋ {t('Add more dishes')}
        </button>
        <button className="link-button danger" onClick={() => setCancelling(true)}>
          {t('Customer left · cancel order')}
        </button>
      </div>

      <div className="order-foot">
        <div className="order-foot-total">
          <span>
            {t('To pay')}
            <small>
              {tn(live.length, '{n} dish', '{n} dishes')}
              {removed.length > 0 && ` · ${tn(removed.length, '{n} removed', '{n} removed')}`}
            </small>
          </span>
          <Money amount={total} size={18} />
        </div>
        <div className="order-foot-buttons">
          {/* The bill before paying (only when receipts are on in More → Receipts). */}
          {receiptSettings().on && (
            <button className="secondary-button" disabled={total <= 0} onClick={() => setShowBill(true)}>
              🧾 {t('Bill')}
            </button>
          )}
          <button className="primary-button" disabled={total <= 0} onClick={() => onPay(order.id)}>
            {t('Pay')} {formatMoney(total)}
          </button>
        </div>
      </div>

      {showBill && <ReceiptSheet orderId={order.id} start="preview" onMessage={onMessage} onClose={() => setShowBill(false)} />}

      {removing && (
        <RemoveSheet
          item={removing.item}
          startQty={removing.qty}
          onClose={() => setRemoving(null)}
          onRemove={(qty, reason) =>
            run(async () => {
              await removeFromOrder(removing.item, qty, reason);
              setRemoving(null);
            })
          }
        />
      )}
      {cancelling && (
        <CancelSheet
          name={name}
          total={total}
          onClose={() => setCancelling(false)}
          onCancel={(foodMade, note) =>
            run(async () => {
              await cancelOrder(order.id, foodMade, note);
              setCancelling(false);
              onMessage(t('{name} cancelled', { name }));
              onBack();
            })
          }
        />
      )}
    </div>
  );
}

function DishPic({ item }: { item: OrderLine }) {
  return item.photo ? <img className="order-pic" src={item.photo} alt="" /> : <span className="order-pic">{shownEmoji(item.emoji)}</span>;
}

// ✕ or − on a dish: how many (for pieces) and why.
function RemoveSheet({
  item,
  startQty,
  onClose,
  onRemove,
}: {
  item: OrderLine;
  startQty: number;
  onClose: () => void;
  onRemove: (qty: number, reason: RemoveReason) => void;
}) {
  const [qty, setQty] = useState(startQty);
  const [reason, setReason] = useState<RemoveReason | null>(null);
  const plate = isMeasuredUnit(item.unit);
  // Pieces: 1, 2, 3 … up to 3 choices, then "All".
  const choices = plate ? [] : Array.from({ length: Math.min(item.qty - 1, 3) }, (_, i) => i + 1);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{t('Remove {name}?', { name: foodName(item.name) })}</h2>
          <button className="link-button" onClick={onClose}>{t('Cancel')}</button>
        </div>
        {plate ? (
          <p className="sheet-note">{t('Remove {qty} of {total}', { qty: measureNice(qty), total: measureNice(item.qty) })}</p>
        ) : (
          item.qty > 1 && (
            <>
              <h3>{t('How many')}</h3>
              <div className="how-many">
                {choices.map((n) => (
                  <button key={n} className={qty === n ? 'active' : ''} onClick={() => setQty(n)}>{n}</button>
                ))}
                <button className={qty === item.qty ? 'active' : ''} onClick={() => setQty(item.qty)}>
                  {t('All {n}', { n: item.qty })}
                </button>
              </div>
            </>
          )
        )}
        <h3>{t('Why')}</h3>
        {REMOVE_REASONS.map((r) => (
          <button key={r} className={reason === r ? 'reason active' : 'reason'} onClick={() => setReason(r)}>
            <span className="reason-icon">{REASON_WORDS[r].icon}</span>
            <span>
              <b>{t(REASON_WORDS[r].label)}</b>
              <small>{t(REASON_WORDS[r].note)}</small>
            </span>
          </button>
        ))}
        <button className="primary-button danger-fill" disabled={!reason} onClick={() => reason && onRemove(qty, reason)}>
          {reason ? t('Remove {qty} {name}', { qty: qtyText(qty, item.unit).replace('×', ''), name: foodName(item.name) }) : t('Pick why')}
        </button>
      </div>
    </div>
  );
}

// The customer walked out: cancel the whole order.
function CancelSheet({
  name,
  total,
  onClose,
  onCancel,
}: {
  name: string;
  total: number;
  onClose: () => void;
  onCancel: (foodMade: boolean, note: string) => void;
}) {
  const [made, setMade] = useState<boolean | null>(null);
  const [note, setNote] = useState('');
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{t('Cancel {name}?', { name })}</h2>
          <button className="link-button" onClick={onClose}>{t('Back')}</button>
        </div>
        <p className="sheet-note">{t('{money} will not be charged.', { money: formatMoney(total) })}</p>
        <h3>{t('Was the food made?')}</h3>
        <button className={made === false ? 'reason active' : 'reason'} onClick={() => setMade(false)}>
          <span className="reason-icon">⏳</span>
          <span>
            <b>{t('No, not made yet')}</b>
            <small>{t('Nothing lost')}</small>
          </span>
        </button>
        <button className={made === true ? 'reason active' : 'reason'} onClick={() => setMade(true)}>
          <span className="reason-icon">🍲</span>
          <span>
            <b>{t('Yes, food was made')}</b>
            <small>{t('Shown to the owner as food lost')}</small>
          </span>
        </button>
        <h3>{t('Note (if you want)')}</h3>
        <input value={note} maxLength={80} placeholder={t('e.g. waited too long')} onChange={(e) => setNote(e.target.value)} />
        <button className="primary-button danger-fill" disabled={made === null} onClick={() => made !== null && onCancel(made, note)}>
          {t('Cancel the order')}
        </button>
      </div>
    </div>
  );
}

// ---------- On the Report ----------

type RemovedRow = {
  id: string;
  order_id: string;
  product_id: string;
  qty: number;
  unit_price: number;
  cost_price: number | null;
  removed_at: string;
  removed_reason: RemoveReason;
  name: string;
  unit: string | null;
  label: string | null;
  number: number | null;
  status: string;
  removed_by_name: string | null;
};

// Leaves out an order cancelled on one phone while another, with no internet,
// took its payment (the sale has the order's id): that food was paid for.
const NOT_PAID_AFTER_ALL = 'NOT EXISTS (SELECT 1 FROM orders c JOIN sales s ON s.id = c.id WHERE c.id = i.order_id AND c.status = \'cancelled\')';

// Dishes that reached an order after its bill was paid on another phone with no
// internet: they were served, but nobody paid for them. By how many is on the
// order against how many was sold.
export function useNotOnBill(start: string, end: string) {
  const { data } = useQuery<OrderLine & { label: string | null; number: number | null; total: number }>(
    `SELECT i.*, o.label, o.number, s.total
     FROM sales s JOIN orders o ON o.sale_id = s.id JOIN order_items i ON i.order_id = o.id
     WHERE i.removed_at IS NULL AND ${createdSince(start, 's.created_at')} AND datetime(s.created_at) >= ? AND datetime(s.created_at) < ?
       AND (SELECT SUM(x.qty) FROM order_items x WHERE x.order_id = o.id AND x.removed_at IS NULL)
         > (SELECT COALESCE(SUM(y.qty), 0) FROM sale_items y WHERE y.sale_id = s.id) + 0.001`,
    [start, end],
  );
  return [...new Set(data.map((r) => r.order_id))]
    .map((id) => {
      const rows = data.filter((r) => r.order_id === id);
      return { id, label: rows[0].label, number: rows[0].number, missing: orderTotal(rows) - rows[0].total };
    })
    .filter((o) => o.missing > 0);
}

// Owner only: what was not paid yet, and every dish taken off or order cancelled.
export function OrdersReport({ start, end }: { start: string; end: string }) {
  const orders = useOpenOrders();
  const now = useNow();
  const [showAll, setShowAll] = useState(false);
  const { data: removed } = useQuery<RemovedRow>(
    `SELECT i.id, i.order_id, i.product_id, i.qty, i.unit_price, p.cost_price, i.removed_at, i.removed_reason, p.name, p.unit,
            o.label, o.number, o.status, st.name AS removed_by_name
     FROM order_items i
     JOIN orders o ON o.id = i.order_id
     JOIN products p ON p.id = i.product_id
     LEFT JOIN staff st ON st.id = i.removed_by
     WHERE i.removed_at IS NOT NULL AND datetime(i.removed_at) >= ? AND datetime(i.removed_at) < ?
       AND ${NOT_PAID_AFTER_ALL}
     ORDER BY datetime(i.removed_at) DESC`,
    [start, end],
  );
  const rows = sameDish(removed); // 3 teas taken off together are one line
  const notOnBill = useNotOnBill(start, end);
  const waiting = orders.reduce((sum, o) => sum + o.total, 0);
  const money = (r: RemovedRow) => lineTotal(r.qty, r.unit_price);
  const removedTotal = rows.reduce((sum, r) => sum + money(r), 0);

  const byReason = REMOVE_REASONS.map((reason) => {
    const mine = rows.filter((r) => r.removed_reason === reason);
    return { reason, count: mine.length, money: mine.reduce((sum, r) => sum + money(r), 0) };
  }).filter((r) => r.count > 0);

  const waiters = new Map<string, number>();
  for (const r of rows) {
    const who = r.removed_by_name ? staffName(r.removed_by_name) : t('Owner');
    waiters.set(who, (waiters.get(who) ?? 0) + money(r));
  }
  const top = Math.max(1, ...waiters.values());

  return (
    <>
      {orders.length > 0 && (
        <div className="card">
          <h3 className="card-title">
            {t('Not paid yet')} · <span className="c-amb">{formatMoney(waiting)}</span>
          </h3>
          <div className="history-row">
            <span>
              <strong>{tn(orders.length, '{n} order waiting', '{n} orders waiting')}</strong>
              <small>
                {t('Oldest: {name}, {time}', { name: orderName(orders[0]), time: waitText(minutesSince(orders[0].created_at, now)) })}
              </small>
            </span>
          </div>
        </div>
      )}

      {notOnBill.length > 0 && (
        <div className="card">
          <h3 className="card-title">
            {t('Added after the bill was paid')} ·{' '}
            <span className="c-neg">{formatMoney(notOnBill.reduce((sum, o) => sum + o.missing, 0))}</span>
          </h3>
          <p className="sheet-note">{t('One phone added a dish while another, with no internet, took the payment. These dishes were not paid for.')}</p>
          {notOnBill.map((o) => (
            <div className="history-row" key={o.id}>
              <strong>{orderName(o)}</strong>
              <strong>{formatMoney(o.missing)}</strong>
            </div>
          ))}
        </div>
      )}

      <div className="card">
        <h3 className="card-title">
          {t('Removed and cancelled')} · <span className="c-neg">{formatMoney(removedTotal)}</span>
        </h3>
        {rows.length === 0 && <p className="sheet-note">{t('Nothing was taken off an order.')}</p>}
        {byReason.map((r) => (
          <div className="history-row" key={r.reason}>
            <span>
              <strong>{reasonLabel(r.reason)}</strong>
              <small>{tn(r.count, '{n} dish', '{n} dishes')}</small>
            </span>
            <strong>{formatMoney(r.money)}</strong>
          </div>
        ))}
      </div>

      {rows.length > 0 && (
        <div className="card">
          <h3 className="card-title">{t('Removed by each waiter')}</h3>
          {[...waiters.entries()]
            .sort((a, b) => b[1] - a[1])
            .map(([who, amount]) => (
              <div className="history-row" key={who}>
                <span className="grow">
                  <strong>{who}</strong>
                  <span className="bar-track">
                    <i style={{ width: `${(amount / top) * 100}%` }} />
                  </span>
                </span>
                <strong>{formatMoney(amount)}</strong>
              </div>
            ))}
          <button className="link-button" onClick={() => setShowAll(!showAll)}>
            {showAll ? t('Hide each change') : t('See each change')}
          </button>
          {showAll &&
            rows.map((r) => (
              <div className="history-row" key={r.id}>
                <span>
                  <strong>
                    {qtyText(r.qty, r.unit)} {foodName(r.name)}
                  </strong>
                  <small>
                    {formatTime(r.removed_at)} · {orderName(r)} · {reasonLabel(r.removed_reason)} ·{' '}
                    {r.removed_by_name ? staffName(r.removed_by_name) : t('Owner')}
                    {r.status === 'cancelled' ? ` · ${t('order cancelled')}` : ''}
                  </small>
                </span>
                <strong>{formatMoney(money(r))}</strong>
              </div>
            ))}
        </div>
      )}
    </>
  );
}
