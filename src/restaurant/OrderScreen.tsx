import { useRef, useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Product, RestaurantTable } from '../db/schema';
import { formatMoney } from '../lib/money';
import { t, tWord } from '../i18n/i18n';
import { minutesSince, orderTitle, useNow, useOpenOrder, KIND_ICON } from './orders';
import {
  addDish,
  cancelOrder,
  changeDishQty,
  createOrder,
  markOut,
  markServed,
  sendToKitchen,
  setDishNote,
  todayKey,
} from './restaurantActions';
import { BillSheet } from './BillSheet';
import { OrderDetailsSheet } from './OrderDetailsSheet';
import { whatsAppNumber } from '../customers/creditReminder';
import { currencyCode } from '../lib/money';

type Line = {
  id: string;
  product_id: string;
  name: string;
  emoji: string | null;
  qty: number;
  unit_price: number;
  note: string | null;
  sent_at: string | null;
  ready_at: string | null;
  served_at: string | null;
};

type Props = {
  orderId: string | null; // null = an empty table: the order starts with the first dish
  tableId: string | null;
  onClose: () => void;
};

// One order: the menu to tap dishes from, and the order at the bottom.
// New dishes wait here until "Send to kitchen", so you can keep adding.
export function OrderScreen({ orderId: startId, tableId, onClose }: Props) {
  const [orderId, setOrderId] = useState(startId);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [showBill, setShowBill] = useState(false);
  const [editDetails, setEditDetails] = useState(false);
  const [noteFor, setNoteFor] = useState<Line | null>(null);
  const [message, setMessage] = useState('');
  const now = useNow();
  const live = useOpenOrder(orderId);
  // Once paid, the order is no longer open: keep showing it while the
  // "Paid" step of the bill is on screen.
  const kept = useRef(live);
  if (live) kept.current = live;
  const order = live ?? kept.current;
  // Making the order happens once, even if two dishes are tapped quickly.
  const creating = useRef<Promise<string> | null>(null);

  const { data: tableRows } = useQuery<RestaurantTable>('SELECT * FROM restaurant_tables WHERE id = ?', [tableId ?? '']);
  const { data: dishes } = useQuery<Product>(
    `SELECT * FROM products WHERE name LIKE ? AND (? = 'All' OR category = ?) ORDER BY category, name`,
    [`%${search}%`, category, category],
  );
  const { data: categoryRows } = useQuery<{ category: string }>(
    "SELECT DISTINCT category FROM products WHERE category IS NOT NULL AND category != '' ORDER BY category",
  );
  const { data: lines } = useQuery<Line>(
    `SELECT i.id, i.product_id, p.name, p.emoji, i.qty, i.unit_price, i.note, i.sent_at, i.ready_at, i.served_at
     FROM order_items i JOIN products p ON p.id = i.product_id
     WHERE i.order_id = ? ORDER BY datetime(i.created_at), i.id`,
    [orderId ?? ''],
  );

  const today = todayKey();
  const title = order ? orderTitle(order) : t('Table {name}', { name: tableRows[0]?.name ?? '' });
  const total = lines.reduce((sum, l) => sum + l.qty * l.unit_price, 0) + (order?.delivery_fee ?? 0);
  const unsent = lines.filter((l) => !l.sent_at).reduce((sum, l) => sum + l.qty, 0);
  const ready = order?.ready ?? 0;
  const qtyOf = (productId: string) => lines.filter((l) => l.product_id === productId).reduce((s, l) => s + l.qty, 0);

  function showMessage(text: string) {
    setMessage(text);
    setTimeout(() => setMessage(''), 3000);
  }

  async function ensureOrder(): Promise<string> {
    if (orderId) return orderId;
    creating.current ??= createOrder({ kind: 'table', tableId });
    const id = await creating.current;
    setOrderId(id);
    return id;
  }

  async function tapDish(p: Product) {
    if (p.sold_out_on === today) {
      showMessage(t('{name} is sold out today.', { name: p.name }));
      return;
    }
    await addDish(await ensureOrder(), p);
  }

  async function send() {
    if (!orderId) return;
    await sendToKitchen(orderId);
    showMessage(t('Sent to the kitchen'));
  }

  // Going back from an order with no dishes at all leaves nothing behind.
  async function back() {
    if (orderId && lines.length === 0) await cancelOrder(orderId);
    onClose();
  }

  // "Your order is on the way" to the customer, when the rider leaves.
  async function sendOut() {
    if (!order) return;
    await markOut(order.id);
    if (order.phone) {
      const text = t('Hello {name}, your order is on the way with {rider}. Total {money}. Thank you!', {
        name: order.customer_name ?? '',
        rider: order.rider || t('our rider'),
        money: formatMoney(total),
      });
      window.open(`https://wa.me/${whatsAppNumber(order.phone, currencyCode())}?text=${encodeURIComponent(text)}`, '_blank');
    }
  }

  const statusTag = (l: Line) =>
    !l.sent_at ? (
      <span className="dish-tag new">{t('New')}</span>
    ) : l.served_at ? (
      <span className="dish-tag done">✓ {t('Served')}</span>
    ) : l.ready_at ? (
      <span className="dish-tag ready">🔔 {t('Ready')}</span>
    ) : (
      <span className="dish-tag sent">{t('In kitchen')}</span>
    );

  return (
    <div className="screen order-screen">
      <header className="sell-header">
        <div className="order-top">
          <button className="back-button" onClick={back} aria-label={t('Back')}>
            ‹
          </button>
          <div className="order-title">
            <h1>
              {order && order.kind !== 'table' ? `${KIND_ICON[order.kind]} ` : ''}
              {title}
            </h1>
            <p>
              {order?.customer_name ? `${order.customer_name} · ` : ''}
              {order?.staff_name ? t('Waiter: {name}', { name: order.staff_name }) : t('New order')}
            </p>
          </div>
          {order && <span className="order-pill">{t('{n} min', { n: minutesSince(order.created_at, now) })}</span>}
        </div>
        {order && order.kind !== 'table' && (
          <button className="details-line" onClick={() => setEditDetails(true)}>
            {order.kind === 'delivery'
              ? `📍 ${order.address || t('Add address')} · 🛵 ${order.rider || t('No rider yet')} · ${formatMoney(order.delivery_fee)}`
              : `👤 ${order.customer_name || t('Add customer name')}`}{' '}
            ✏️
          </button>
        )}
        <input
          className="search"
          type="search"
          placeholder={t('Find a dish')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </header>

      <div className="chips page-chips">
        {['All', ...categoryRows.map((c) => c.category)].map((c) => (
          <button key={c} className={c === category ? 'chip active' : 'chip'} onClick={() => setCategory(c)}>
            {tWord(c)}
          </button>
        ))}
      </div>

      {dishes.length === 0 && <p className="empty">{t('No dishes yet. Add them on the Menu tab.')}</p>}
      <div className="dish-grid">
        {dishes.map((p) => {
          const out = p.sold_out_on === today;
          const qty = qtyOf(p.id);
          return (
            <button key={p.id} className={`dish-card${out ? ' out' : ''}`} onClick={() => tapDish(p)}>
              {qty > 0 && <span className="in-cart-badge">{qty}</span>}
              {out && <span className="sold-out-tag">{t('Sold out')}</span>}
              <span className="product-emoji">{p.emoji}</span>
              <span className="product-name">{p.name}</span>
              <span className="product-price">{(p.price ?? 0).toLocaleString('en-US')}</span>
            </button>
          );
        })}
      </div>

      {lines.length > 0 && order && (
        <div className="order-panel">
          <div className="order-panel-head">
            <span>{t('Order')}</span>
            <strong>{formatMoney(total)}</strong>
          </div>
          <div className="order-lines">
            {lines.map((l) => (
              <div className="order-line" key={l.id}>
                {!l.sent_at ? (
                  <span className="qty-controls">
                    <button onClick={() => changeDishQty(l.id, -1)} aria-label={t('Remove one')}>
                      −
                    </button>
                    <span>{l.qty}</span>
                    <button onClick={() => changeDishQty(l.id, 1)} aria-label={t('Add one')}>
                      +
                    </button>
                  </span>
                ) : (
                  <span className="dish-qty">{l.qty}×</span>
                )}
                <span className="order-line-name">
                  {l.name}
                  {l.note ? <small className="dish-note">⚠ {l.note}</small> : null}
                  {!l.sent_at && (
                    <button className="link-button note-link" onClick={() => setNoteFor(l)}>
                      ✏️ {l.note ? t('Change note') : t('Note for the kitchen')}
                    </button>
                  )}
                </span>
                {statusTag(l)}
                <strong>{(l.qty * l.unit_price).toLocaleString('en-US')}</strong>
              </div>
            ))}
            {order.delivery_fee > 0 && (
              <div className="order-line">
                <span className="dish-qty">🛵</span>
                <span className="order-line-name">{t('Delivery fee')}</span>
                <strong>{order.delivery_fee.toLocaleString('en-US')}</strong>
              </div>
            )}
          </div>
          <div className="order-actions">
            <button className="secondary-button" onClick={() => setShowBill(true)}>
              🧾 {t('Bill')}
            </button>
            {unsent > 0 ? (
              <button className="primary-button" onClick={send}>
                👨‍🍳 {t('Send {n} new to kitchen', { n: unsent })}
              </button>
            ) : ready > 0 && order.kind === 'delivery' && !order.out_at ? (
              <button className="primary-button" onClick={sendOut}>
                🛵 {t('Out with rider')}
              </button>
            ) : ready > 0 ? (
              <button className="primary-button" onClick={() => markServed(order.id)}>
                🍽️ {order.kind === 'table' ? t('Food taken to table') : t('Picked up')}
              </button>
            ) : (
              <button className="primary-button" disabled>
                {order.cooking > 0 ? `⏳ ${t('Cooking…')}` : `✓ ${t('All sent')}`}
              </button>
            )}
          </div>
        </div>
      )}

      {noteFor && (
        <NoteSheet
          line={noteFor}
          onSave={async (note) => {
            await setDishNote(noteFor.id, note);
            setNoteFor(null);
          }}
          onClose={() => setNoteFor(null)}
        />
      )}
      {showBill && order && (
        <BillSheet
          order={order}
          onClose={() => setShowBill(false)}
          onClosedOrder={() => {
            setShowBill(false);
            onClose();
          }}
        />
      )}
      {editDetails && order && (
        <OrderDetailsSheet kind={order.kind} order={order} onClose={() => setEditDetails(false)} onSaved={() => setEditDetails(false)} />
      )}
      {message && <div className="toast">{message}</div>}
    </div>
  );
}

// A note on one dish for the cook: "without pepper", "extra rice".
function NoteSheet({ line, onSave, onClose }: { line: Line; onSave: (note: string) => void; onClose: () => void }) {
  const [note, setNote] = useState(line.note ?? '');
  const quick = [t('Without pepper'), t('Extra rice'), t('No onion'), t('Small portion')];
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet form" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{line.name}</h2>
          <button className="link-button" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>
        <label>
          {t('Note for the kitchen')}
          <input value={note} onChange={(e) => setNote(e.target.value)} autoFocus />
        </label>
        <div className="chiprow">
          {quick.map((q) => (
            <button key={q} type="button" className="chip" onClick={() => setNote(q)}>
              {q}
            </button>
          ))}
        </div>
        <button className="primary-button" onClick={() => onSave(note)}>
          {t('Save')}
        </button>
      </div>
    </div>
  );
}
