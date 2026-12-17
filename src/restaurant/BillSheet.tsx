import { useEffect, useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Shop } from '../db/schema';
import { shopId } from '../db/database';
import { CheckoutSheet, type CheckoutChoice } from '../components/CheckoutSheet';
import { formatMoney, currencyCode } from '../lib/money';
import { useSession } from '../session/SessionContext';
import { whatsAppNumber } from '../customers/creditReminder';
import { t } from '../i18n/i18n';
import { orderTitle, type OpenOrder } from './orders';
import { billLines, cancelOrder, payOrder, setBillAsked, type BillLine } from './restaurantActions';

type Props = {
  order: OpenOrder;
  onClose: () => void;
  onClosedOrder: () => void; // paid or cancelled: go back to the tables
};

// The bill: what the order comes to, an easy split ("each pays"), then the
// usual payment step (cash, MoMo, Airtel, or a client's credit book).
export function BillSheet({ order, onClose, onClosedOrder }: Props) {
  const [lines, setLines] = useState<BillLine[]>([]);
  const [split, setSplit] = useState(1);
  const [step, setStep] = useState<'bill' | 'pay' | 'done'>('bill');
  const [result, setResult] = useState<{ change: number; bookChange: number } | null>(null);
  const { isOwner } = useSession();
  const { data: shops } = useQuery<Shop>('SELECT * FROM shops ORDER BY id = ? DESC LIMIT 1', [shopId()]);

  useEffect(() => {
    billLines(order.id).then(setLines);
  }, [order.id, order.total]);

  const total = order.total;
  const nothingSent = order.cooking + order.ready === 0 && lines.length === 0;

  async function pay(choice: CheckoutChoice) {
    const r = await payOrder(order.id, total, choice);
    setResult(r);
    setStep('done');
  }

  async function cancel() {
    if (!window.confirm(t('Close this order without payment?'))) return;
    await cancelOrder(order.id);
    onClosedOrder();
  }

  // The receipt as a WhatsApp message.
  function receiptText() {
    const items = lines.map((l) => `${l.qty}× ${l.name}  ${(l.qty * l.unit_price).toLocaleString('en-US')}`);
    if (order.delivery_fee > 0) items.push(`${t('Delivery fee')}  ${order.delivery_fee.toLocaleString('en-US')}`);
    return [
      `*${shops[0]?.name ?? ''}*`,
      `${orderTitle(order)} · ${new Date().toLocaleDateString('en-GB')}`,
      '',
      ...items,
      '',
      `*${t('Total')}: ${formatMoney(total)}*`,
      t('Thank you! Welcome again 🙏'),
    ].join('\n');
  }
  const receiptLink = () =>
    order.phone
      ? `https://wa.me/${whatsAppNumber(order.phone, currencyCode())}?text=${encodeURIComponent(receiptText())}`
      : `https://wa.me/?text=${encodeURIComponent(receiptText())}`;

  if (step === 'pay') {
    return <CheckoutSheet total={total} initialCustomerId={order.customer_id} backLabel={t('Back to bill')} onConfirm={pay} onBack={() => setStep('bill')} />;
  }

  return (
    <div className="sheet-backdrop" onClick={step === 'done' ? onClosedOrder : onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>
            🧾 {t('Bill')} · {orderTitle(order)}
          </h2>
          <button className="link-button" onClick={step === 'done' ? onClosedOrder : onClose}>
            {t('Close')}
          </button>
        </div>

        <div className="bill-box">
          {lines.map((l) => (
            <div className="bill-line" key={`${l.product_id}-${l.unit_price}`}>
              <span>
                {l.qty}× {l.name}
              </span>
              <span>{(l.qty * l.unit_price).toLocaleString('en-US')}</span>
            </div>
          ))}
          {order.delivery_fee > 0 && (
            <div className="bill-line">
              <span>{t('Delivery fee')}</span>
              <span>{order.delivery_fee.toLocaleString('en-US')}</span>
            </div>
          )}
          <div className="bill-line total">
            <span>{t('Total')}</span>
            <span>{formatMoney(total)}</span>
          </div>
        </div>

        {step === 'done' ? (
          <>
            <div className="change-box">
              <span>✓ {t('Paid')}</span>
              <strong>
                {result && result.change > 0
                  ? t('Give change {money}', { money: formatMoney(result.change) })
                  : formatMoney(total)}
              </strong>
            </div>
            <a className="secondary-button whatsapp-button" href={receiptLink()} target="_blank" rel="noreferrer">
              🟢 {t('Send receipt on WhatsApp')}
            </a>
            <button className="primary-button" onClick={onClosedOrder}>
              {order.kind === 'table' ? t('Done · table is free') : t('Done')}
            </button>
          </>
        ) : (
          <>
            <h3>{t('Split the bill?')}</h3>
            <div className="chiprow">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} className={split === n ? 'chip active' : 'chip'} onClick={() => setSplit(n)}>
                  {n === 1 ? t('One bill') : t('{n} people', { n })}
                </button>
              ))}
            </div>
            {split > 1 && (
              <p className="split-note">
                {t('Each person pays {money}', { money: formatMoney(Math.ceil(total / split / 100) * 100) })}
              </p>
            )}

            {order.kind === 'table' && (
              <button className="secondary-button" onClick={() => setBillAsked(order.id, !order.bill_asked_at)}>
                {order.bill_asked_at ? `↩ ${t('Not asking for the bill')}` : `🙋 ${t('Table asked for the bill')}`}
              </button>
            )}
            <button className="primary-button" disabled={total <= 0} onClick={() => setStep('pay')}>
              💵 {t('Pay {money}', { money: formatMoney(total) })}
            </button>
            {(isOwner || nothingSent) && (
              <button className="link-button danger" onClick={cancel}>
                {t('Close order without payment')}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
