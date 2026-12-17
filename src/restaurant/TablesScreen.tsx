import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { RestaurantTable, Shop } from '../db/schema';
import { shopId } from '../db/database';
import { formatMoney, formatShort } from '../lib/money';
import { periodStart } from '../lib/dates';
import { useSession } from '../session/SessionContext';
import { RenewReminder } from '../access/AccessScreens';
import { currentAccess } from '../access/access';
import { t, tn } from '../i18n/i18n';
import { KIND_ICON, minutesSince, orderTitle, useNow, useOpenOrders, type OpenOrder } from './orders';
import { OrderScreen } from './OrderScreen';
import { OrderDetailsSheet } from './OrderDetailsSheet';
import { createOrder, type OrderKind } from './restaurantActions';

type View = 'table' | 'takeaway' | 'delivery';
// What is open on top of the tables: an order (or an empty table's new order).
type Opened = { orderId: string | null; tableId: string | null };

// A table's colour: free, eating, food ready (waiter: take it), or wants the bill.
function tableState(o: OpenOrder | undefined) {
  if (!o) return 'free';
  if (o.bill_asked_at) return 'bill';
  if (o.ready > 0) return 'ready';
  return 'eat';
}

// The Restaurant home screen: every table at a glance, plus the open
// takeaways and deliveries. Tap a table or an order to add dishes or pay.
export function TablesScreen() {
  const [view, setView] = useState<View>('table');
  const [opened, setOpened] = useState<Opened | null>(null);
  const [newKind, setNewKind] = useState<OrderKind | null>(null);
  const { staff } = useSession();
  const now = useNow();
  const orders = useOpenOrders();
  const { data: tables } = useQuery<RestaurantTable>('SELECT * FROM restaurant_tables ORDER BY sort, name');
  const { data: shops } = useQuery<Shop>('SELECT * FROM shops ORDER BY id = ? DESC LIMIT 1', [shopId()]);
  const { data: todayRows } = useQuery<{ sales: number }>(
    'SELECT COALESCE(SUM(total), 0) AS sales FROM sales WHERE datetime(created_at) >= ?',
    [periodStart(0)],
  );

  if (opened) {
    return <OrderScreen orderId={opened.orderId} tableId={opened.tableId} onClose={() => setOpened(null)} />;
  }

  const byTable = new Map(orders.filter((o) => o.kind === 'table').map((o) => [o.table_id, o]));
  const takeaways = orders.filter((o) => o.kind === 'takeaway');
  const deliveries = orders.filter((o) => o.kind === 'delivery');
  const openBills = orders.reduce((sum, o) => sum + o.total, 0);
  const inKitchen = orders.filter((o) => o.cooking > 0).length;
  // Tables whose order is from a table that was since removed still show.
  const lostTableOrders = orders.filter((o) => o.kind === 'table' && !tables.some((tb) => tb.id === o.table_id));

  async function startTakeaway() {
    const id = await createOrder({ kind: 'takeaway' });
    setOpened({ orderId: id, tableId: null });
  }

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>{shops[0]?.name ?? t('Your shop')}</h1>
        <p>{t('Working: {name}', { name: staff?.name ?? t('Owner') })}</p>
        <div className="today">
          <div>
            <small>{t('Sales today')}</small>
            <strong>{formatShort(todayRows[0]?.sales ?? 0)}</strong>
          </div>
          <div>
            <small>{t('Open bills')}</small>
            <strong>{formatShort(openBills)}</strong>
          </div>
          <div className="warn">
            <small>{t('In kitchen')}</small>
            <strong>{tn(inKitchen, '{n} order', '{n} orders')}</strong>
          </div>
        </div>
        <div className="hero-seg">
          <button className={view === 'table' ? 'active' : ''} onClick={() => setView('table')}>
            {t('Tables')} <em className="seg-count">{byTable.size}</em>
          </button>
          <button className={view === 'takeaway' ? 'active' : ''} onClick={() => setView('takeaway')}>
            {t('Takeaway')} <em className="seg-count">{takeaways.length}</em>
          </button>
          <button className={view === 'delivery' ? 'active' : ''} onClick={() => setView('delivery')}>
            {t('Delivery')} <em className="seg-count">{deliveries.length}</em>
          </button>
        </div>
      </header>
      <RenewReminder access={currentAccess()} />

      {view === 'table' && (
        <>
          <div className="table-legend">
            <span><i className="free" />{t('Free')}</span>
            <span><i className="eat" />{t('Eating')}</span>
            <span><i className="ready" />{t('Food ready')}</span>
            <span><i className="bill" />{t('Wants bill')}</span>
          </div>
          {tables.length === 0 && <p className="empty">{t('No tables yet. Add them in More → Tables.')}</p>}
          <div className="table-grid">
            {tables.map((tb) => {
              const o = byTable.get(tb.id);
              const state = tableState(o);
              return (
                <button key={tb.id} className={`table-tile ${state}`} onClick={() => setOpened({ orderId: o?.id ?? null, tableId: tb.id })}>
                  <small>{t('Table')}</small>
                  <b>{tb.name}</b>
                  {o ? (
                    <>
                      <strong>{o.total.toLocaleString('en-US')}</strong>
                      <small>
                        {state === 'bill' ? `🧾 ${t('Bill')}` : state === 'ready' ? `🔔 ${t('Ready')}` : t('{n} min', { n: minutesSince(o.created_at, now) })}
                      </small>
                    </>
                  ) : (
                    <strong className="free-word">{t('Free')}</strong>
                  )}
                </button>
              );
            })}
          </div>
          {lostTableOrders.length > 0 && <OrderList orders={lostTableOrders} now={now} onOpen={(id) => setOpened({ orderId: id, tableId: null })} />}
        </>
      )}

      {view === 'takeaway' && (
        <OrderList orders={takeaways} now={now} onOpen={(id) => setOpened({ orderId: id, tableId: null })} />
      )}
      {view === 'delivery' && (
        <OrderList orders={deliveries} now={now} onOpen={(id) => setOpened({ orderId: id, tableId: null })} />
      )}

      <div className="order-buttons">
        <button className="secondary-button" onClick={startTakeaway}>
          🥡 {t('New takeaway')}
        </button>
        <button className="secondary-button" onClick={() => setNewKind('delivery')}>
          🛵 {t('New delivery order')}
        </button>
      </div>

      {newKind && (
        <OrderDetailsSheet
          kind={newKind}
          onClose={() => setNewKind(null)}
          onSaved={(id) => {
            setNewKind(null);
            setOpened({ orderId: id, tableId: null });
          }}
        />
      )}
    </div>
  );
}

// Takeaways and deliveries: one row each, oldest first.
function OrderList({ orders, now, onOpen }: { orders: OpenOrder[]; now: number; onOpen: (id: string) => void }) {
  if (orders.length === 0) return <p className="empty">{t('No open orders.')}</p>;
  return (
    <div className="stock-list">
      {orders.map((o) => (
        <button key={o.id} className="stock-row order-row" onClick={() => onOpen(o.id)}>
          <span className="product-emoji small">{KIND_ICON[o.kind]}</span>
          <span className="order-row-text">
            <strong>
              {orderTitle(o)}
              {o.customer_name ? ` · ${o.customer_name}` : ''}
            </strong>
            <small>
              {t('{n} min', { n: minutesSince(o.created_at, now) })} · {tn(o.dishes, '{n} dish', '{n} dishes')}
              {o.kind === 'delivery' && o.address ? ` · 📍 ${o.address}` : ''}
            </small>
            <span className="order-tags">
              {o.unsent > 0 && <span className="dish-tag new">{t('Not sent')}</span>}
              {o.cooking > 0 && <span className="dish-tag sent">{t('In kitchen')}</span>}
              {o.ready > 0 && <span className="dish-tag ready">🔔 {t('Ready')}</span>}
              {o.out_at && <span className="dish-tag out">🛵 {t('On the way')}</span>}
            </span>
          </span>
          <strong>{formatMoney(o.total)}</strong>
        </button>
      ))}
    </div>
  );
}
