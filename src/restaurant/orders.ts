import { useEffect, useState } from 'react';
import { useQuery } from '@powersync/react';
import { parseDbTime } from '../lib/dates';
import { t, type Text } from '../i18n/i18n';

// Shared bits for the restaurant screens: the open orders with their totals,
// a clock that ticks so "12 min" goes up by itself, and order titles.

export type OpenOrder = {
  id: string;
  number: number | null;
  kind: 'table' | 'takeaway' | 'delivery';
  table_id: string | null;
  table_name: string | null;
  customer_id: string | null;
  customer_name: string | null;
  phone: string | null;
  address: string | null;
  rider: string | null;
  delivery_fee: number;
  bill_asked_at: string | null;
  out_at: string | null;
  staff_name: string | null;
  created_at: string;
  total: number; // dishes + delivery fee
  dishes: number; // how many dishes in all
  cooking: number; // sent, not ready yet
  ready: number; // ready, not taken to the table yet
  unsent: number; // added, not sent to the kitchen yet
};

// Every open order (or just one), with what it comes to and where its dishes are.
export const OPEN_ORDERS_SQL = `
  SELECT o.id, o.number, o.kind, o.table_id, tb.name AS table_name, o.customer_id, o.customer_name, o.phone,
         o.address, o.rider, COALESCE(o.delivery_fee, 0) AS delivery_fee, o.bill_asked_at, o.out_at,
         st.name AS staff_name, o.created_at,
         COALESCE(SUM(i.qty * i.unit_price), 0) + COALESCE(o.delivery_fee, 0) AS total,
         COALESCE(SUM(i.qty), 0) AS dishes,
         COALESCE(SUM(CASE WHEN i.sent_at IS NOT NULL AND i.ready_at IS NULL THEN i.qty ELSE 0 END), 0) AS cooking,
         COALESCE(SUM(CASE WHEN i.ready_at IS NOT NULL AND i.served_at IS NULL THEN i.qty ELSE 0 END), 0) AS ready,
         COALESCE(SUM(CASE WHEN i.id IS NOT NULL AND i.sent_at IS NULL THEN i.qty ELSE 0 END), 0) AS unsent
  FROM orders o
  LEFT JOIN order_items i ON i.order_id = o.id
  LEFT JOIN restaurant_tables tb ON tb.id = o.table_id
  LEFT JOIN staff st ON st.id = o.staff_id
  WHERE o.status = 'open'`;

export function useOpenOrders() {
  return useQuery<OpenOrder>(`${OPEN_ORDERS_SQL} GROUP BY o.id ORDER BY datetime(o.created_at)`).data;
}

export function useOpenOrder(orderId: string | null) {
  const { data } = useQuery<OpenOrder>(`${OPEN_ORDERS_SQL} AND o.id = ? GROUP BY o.id`, [orderId ?? '']);
  return data[0] ?? null;
}

// The time now, updated every 30 seconds, so waiting times count up on screen.
export function useNow(everyMs = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [everyMs]);
  return now;
}

// Whole minutes from a database time until now.
export function minutesSince(dbTime: string | null, now: number) {
  if (!dbTime) return 0;
  return Math.max(0, Math.floor((now - parseDbTime(dbTime).getTime()) / 60_000));
}

// "Table 4", "Takeaway #3", "Delivery #14".
export function orderTitle(o: { kind: string; number: number | null; table_name: string | null }) {
  if (o.kind === 'table') return t('Table {name}', { name: o.table_name ?? '?' });
  const word: Text = o.kind === 'delivery' ? 'Delivery' : 'Takeaway';
  return `${t(word)} #${o.number ?? ''}`;
}

export const KIND_ICON: Record<string, string> = { table: '🍽️', takeaway: '🥡', delivery: '🛵' };
