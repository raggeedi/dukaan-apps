import { useState } from 'react';
import { useQuery } from '@powersync/react';
import { periodStart } from '../lib/dates';
import { t } from '../i18n/i18n';
import { KIND_ICON, minutesSince, orderTitle, useNow } from './orders';
import { markReady, markServed } from './restaurantActions';

type Row = {
  order_id: string;
  sent_at: string;
  ready_at: string | null;
  kind: string;
  number: number | null;
  table_name: string | null;
  customer_name: string | null;
  staff_name: string | null;
  qty: number;
  name: string;
  note: string | null;
};

// A ticket: the dishes of one order that were sent to the kitchen together.
type Ticket = { key: string; rows: Row[]; first: Row };

// After this many minutes a ticket turns amber, and then red.
const SLOW_MIN = 10;
const LATE_MIN = 20;

// The Kitchen tab, for the cook's phone or a tablet on the wall. New orders
// appear by themselves, oldest first. Ready tells the waiter (the table
// turns blue); the Ready list shows what is waiting to be taken.
export function KitchenScreen() {
  const [view, setView] = useState<'cooking' | 'ready'>('cooking');
  const now = useNow(15_000);

  // Today's dishes that are cooking, or ready and not yet taken.
  const { data: rows } = useQuery<Row>(
    `SELECT i.order_id, i.sent_at, i.ready_at, o.kind, o.number, tb.name AS table_name, o.customer_name,
            st.name AS staff_name, i.qty, p.name, i.note
     FROM order_items i
     JOIN orders o ON o.id = i.order_id
     JOIN products p ON p.id = i.product_id
     LEFT JOIN restaurant_tables tb ON tb.id = o.table_id
     LEFT JOIN staff st ON st.id = i.staff_id
     WHERE i.sent_at IS NOT NULL AND i.served_at IS NULL AND o.status != 'cancelled'
       AND datetime(i.sent_at) >= ?
     ORDER BY datetime(i.sent_at), i.created_at`,
    [periodStart(0)],
  );

  // Group the dishes into tickets.
  function tickets(list: Row[]): Ticket[] {
    const map = new Map<string, Ticket>();
    for (const r of list) {
      const key = `${r.order_id}|${r.sent_at}`;
      const ticket = map.get(key);
      if (ticket) ticket.rows.push(r);
      else map.set(key, { key, rows: [r], first: r });
    }
    return [...map.values()];
  }
  const cooking = tickets(rows.filter((r) => !r.ready_at));
  const ready = tickets(rows.filter((r) => r.ready_at));
  const shown = view === 'cooking' ? cooking : ready;

  return (
    <div className="screen">
      <header className="sell-header kitchen-header">
        <h1>👨‍🍳 {t('Kitchen')}</h1>
        <p>{t('New orders appear here by themselves.')}</p>
        <div className="hero-seg two">
          <button className={view === 'cooking' ? 'active' : ''} onClick={() => setView('cooking')}>
            {t('Cooking')} <em className="seg-count">{cooking.length}</em>
          </button>
          <button className={view === 'ready' ? 'active' : ''} onClick={() => setView('ready')}>
            {t('Ready')} <em className="seg-count">{ready.length}</em>
          </button>
        </div>
      </header>

      {shown.length === 0 && (
        <p className="empty">{view === 'cooking' ? t('Nothing to cook right now.') : t('Nothing waiting to be taken.')}</p>
      )}
      <div className="ticket-list">
        {shown.map(({ key, rows: dishes, first }) => {
          const mins = minutesSince(first.sent_at, now);
          const speed = view === 'ready' ? '' : mins >= LATE_MIN ? ' late' : mins >= SLOW_MIN ? ' slow' : '';
          return (
            <div key={key} className={`ticket${speed}`}>
              <div className="ticket-head">
                <b>
                  {orderTitle(first)}
                  {first.kind !== 'table' && first.customer_name ? ` · ${first.customer_name}` : ''}
                </b>
                {first.kind !== 'table' && (
                  <span className={`kind-tag ${first.kind}`}>
                    {KIND_ICON[first.kind]} {first.kind === 'delivery' ? t('Delivery') : t('Takeaway')}
                  </span>
                )}
                <span className="ticket-time">⏱ {t('{n} min', { n: mins })}</span>
              </div>
              <ul>
                {dishes.map((d, n) => (
                  <li key={n}>
                    <span>{d.qty}×</span>
                    {d.name}
                    {d.note && <small>⚠ {d.note}</small>}
                  </li>
                ))}
              </ul>
              {first.staff_name && <div className="ticket-who">{t('Sent by {name}', { name: first.staff_name })}</div>}
              {view === 'cooking' ? (
                <button className="primary-button" onClick={() => markReady(first.order_id, first.sent_at)}>
                  ✓ {t('Ready')}
                </button>
              ) : (
                <button className="secondary-button" onClick={() => markServed(first.order_id)}>
                  🍽️ {first.kind === 'table' ? t('Food taken to table') : t('Picked up')}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
