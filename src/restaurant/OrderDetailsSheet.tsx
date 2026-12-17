import { useEffect, useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Customer } from '../db/schema';
import { addCustomer } from '../customers/customerActions';
import { t } from '../i18n/i18n';
import type { OpenOrder } from './orders';
import { createOrder, updateOrderDetails, type NewOrder, type OrderKind } from './restaurantActions';

type Props = {
  kind: OrderKind;
  order?: OpenOrder; // given: change this order's details; empty: a new order
  onClose: () => void;
  onSaved: (orderId: string) => void;
};

// Who a takeaway or delivery is for. For a delivery: where to bring it, which
// boda rider takes it, and the delivery fee. A regular customer fills in by
// themselves (pick their name), and a new one is saved as a client.
export function OrderDetailsSheet({ kind, order, onClose, onSaved }: Props) {
  const delivery = kind === 'delivery';
  const [name, setName] = useState(order?.customer_name ?? '');
  const [phone, setPhone] = useState(order?.phone ?? '');
  const [address, setAddress] = useState(order?.address ?? '');
  const [rider, setRider] = useState(order?.rider ?? '');
  const [fee, setFee] = useState(order ? String(order.delivery_fee || '') : '');
  const [customerId, setCustomerId] = useState<string | null>(order?.customer_id ?? null);
  const [busy, setBusy] = useState(false);

  // Clients whose name or phone matches what is typed (regulars).
  const { data: matches } = useQuery<Customer>(
    `SELECT * FROM customers WHERE ? != '' AND (name LIKE ? OR phone LIKE ?) ORDER BY name LIMIT 4`,
    [name.trim(), `%${name.trim()}%`, `%${name.trim()}%`],
  );
  // Riders used before, newest first, so one tap picks them again.
  const { data: riderRows } = useQuery<{ rider: string }>(
    `SELECT rider FROM orders WHERE rider IS NOT NULL AND rider != '' GROUP BY rider ORDER BY MAX(datetime(created_at)) DESC LIMIT 5`,
  );
  async function pick(c: Customer) {
    setCustomerId(c.id);
    setName(c.name ?? '');
    setPhone(c.phone ?? '');
  }
  // The address this client had last time, filled in when they are picked.
  const { data: lastAddress } = useQuery<{ address: string }>(
    `SELECT address FROM orders WHERE customer_id = ? AND address IS NOT NULL AND address != '' ORDER BY datetime(created_at) DESC LIMIT 1`,
    [customerId ?? ''],
  );
  const last = lastAddress[0]?.address;
  useEffect(() => {
    if (delivery && last) setAddress((now) => now || last);
  }, [delivery, last]);

  const ready = !delivery || (name.trim() !== '' && address.trim() !== '');

  async function save() {
    setBusy(true);
    let id = customerId;
    // A new customer with a phone number becomes a client, so next time
    // they fill in by themselves (and can pay on credit).
    if (!id && name.trim() && phone.trim().length >= 7) id = await addCustomer(name.trim(), phone.trim());
    const details: NewOrder = {
      kind,
      customerId: id,
      customerName: name.trim(),
      phone: phone.trim(),
      address: address.trim(),
      rider: rider.trim(),
      deliveryFee: Math.round(Number(fee) || 0),
    };
    if (order) {
      await updateOrderDetails(order.id, details);
      onSaved(order.id);
    } else {
      onSaved(await createOrder(details));
    }
  }

  const seen = matches.filter((c) => c.id !== customerId && c.name !== name);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet form" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{delivery ? `🛵 ${order ? t('Delivery') : t('New delivery order')}` : `🥡 ${t('Takeaway')}`}</h2>
          <button className="link-button" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>

        <label>
          {t('Customer')}
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setCustomerId(null);
            }}
            placeholder={t('Name or phone')}
            autoFocus={!order}
          />
        </label>
        {customerId && <p className="good-text">✓ {t('Regular customer')}</p>}
        {seen.map((c) => (
          <button key={c.id} type="button" className="client-row" onClick={() => pick(c)}>
            <strong>{c.name}</strong>
            <span>{c.phone}</span>
          </button>
        ))}
        <label>
          {t('Phone (WhatsApp)')}
          <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </label>

        {delivery && (
          <>
            <label>
              {t('Where to bring it')}
              <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder={t('e.g. Kisenyi, near the mosque, 2nd floor')} />
            </label>
            <label>
              {t('Boda rider')}
              <input value={rider} onChange={(e) => setRider(e.target.value)} />
            </label>
            {riderRows.length > 0 && (
              <div className="chiprow">
                {riderRows.map((r) => (
                  <button key={r.rider} type="button" className={rider === r.rider ? 'chip active' : 'chip'} onClick={() => setRider(r.rider)}>
                    {r.rider}
                  </button>
                ))}
              </div>
            )}
            <label>
              {t('Delivery fee')}
              <input inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value.replace(/\D/g, ''))} placeholder="0" />
            </label>
            <div className="chiprow">
              {[1000, 2000, 3000, 5000].map((n) => (
                <button key={n} type="button" className={Number(fee) === n ? 'chip active' : 'chip'} onClick={() => setFee(String(n))}>
                  {n.toLocaleString('en-US')}
                </button>
              ))}
            </div>
          </>
        )}

        <button className="primary-button" disabled={!ready || busy} onClick={save}>
          {order ? t('Save') : t('Next: add dishes')}
        </button>
      </div>
    </div>
  );
}
