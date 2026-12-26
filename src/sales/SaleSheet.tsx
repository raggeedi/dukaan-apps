import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@powersync/react';
import type { CartLine } from '../cart/useCart';
import { stepFor } from '../cart/useCart';
import { db } from '../db/database';
import { PayMethodPicker } from '../components/PayMethodPicker';
import { InlinePic, ProductPic } from '../components/ProductPic';
import { MoneySign } from '../components/MoneySign';
import { createdSince, formatDay, formatTime, parseDbTime, periodStart, sameDay } from '../lib/dates';
import { reportError } from '../lib/errorReports';
import { foodName } from '../lib/foodNames';
import { currencyCode, currencySign, formatMoney, moneyNumber } from '../lib/money';
import { methodInfo, payMethods, type PaymentMethod } from '../lib/payments';
import { staffName } from '../lib/staffName';
import { exactQty, isMeasured, itemLabelSql, lineTotal, qtyNice, stockText } from '../lib/units';
import { useBusy } from '../lib/useBusy';
import { inPaidMoney, receiptCode } from '../receipts/receipt';
import { t, tn, tWord } from '../i18n/i18n';
import { useSession } from '../session/SessionContext';
import { RETURN_REASONS, reasonShort, reasonNote } from './returnReasons';
import { hasStock } from '../meat/noStock';
import { askToCancel, loadSale, planReturn, refuseToCancel, saveReturn, SaleChangedError, type ReturnReason, type SaleDetails } from './saveReturn';

type Props = {
  saleId: string;
  receiptsOn: boolean;
  onReceipt: (saleId: string) => void;
  // Puts these lines in the cart and opens Sell. False: the cart is not empty.
  onSellAgain: (lines: CartLine[]) => boolean;
  onMessage: (text: string) => void;
  onClose: () => void;
};

type Done = { given: { by: string; text: string }[]; kept: number; offBook: number; value: number; all: boolean; reason: ReturnReason; lines: { line: SaleDetails['lines'][number]; qty: number }[] };

// One sale (Report → tap it): what was sold and how it was paid. The owner can
// cancel it or take some items back; a cashier can ask the owner to.
export function SaleSheet(props: Props) {
  const { saleId, onClose } = props;
  const [details, setDetails] = useState<SaleDetails | null>(null);
  const [step, setStep] = useState<'sale' | 'return'>('sale');
  const [done, setDone] = useState<Done | null>(null);
  // Read again when anything about the sale changes, also from another phone.
  const { data: marks } = useQuery<{ mark: string }>(
    `SELECT (SELECT COUNT(*) FROM sales WHERE returns_sale_id = s.id) || '/' || COALESCE(s.cancel_asked_at, '') || COALESCE(s.cancel_answer, '')
            || '/' || COALESCE((SELECT SUM(amount) FROM credit_entries e WHERE e.customer_id = s.customer_id), 0) AS mark
     FROM sales s WHERE s.id = ?`,
    [saleId],
  );
  const mark = marks[0]?.mark;
  useEffect(() => {
    let live = true;
    void loadSale(saleId).then((d) => live && setDetails(d));
    return () => {
      live = false;
    };
  }, [saleId, mark]);

  if (!details) return null;
  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet sale-sheet" onClick={(e) => e.stopPropagation()}>
        {done ? (
          <DoneView done={done} {...props} />
        ) : step === 'return' ? (
          <ReturnView details={details} onBack={() => setStep('sale')} onDone={setDone} onMessage={props.onMessage} />
        ) : (
          <SaleView details={details} {...props} onReturn={() => setStep('return')} />
        )}
      </div>
    </div>,
    document.body,
  );
}

function Row({ label, value, tone = '', note }: { label: React.ReactNode; value: string; tone?: string; note?: string }) {
  return (
    <div className="history-row">
      <span>
        <span>{label}</span>
        {note && <small>{note}</small>}
      </span>
      <strong className={tone}>{value}</strong>
    </div>
  );
}

function SaleView({ details, receiptsOn, onReceipt, onMessage, onClose, onReturn }: Props & { details: SaleDetails; onReturn: () => void }) {
  const { sale, lines } = details;
  const { isOwner, workerPhone } = useSession();
  const [note, setNote] = useState('');
  const saving = useBusy();
  const { data: returns } = useQuery<{ id: string; total: number; return_reason: string; return_all: number; created_at: string; items: string | null; by: string | null }>(
    `SELECT r.id, r.total, r.return_reason, r.return_all, r.created_at, st.name AS by,
            (SELECT group_concat(${itemLabelSql()}, ', ') FROM sale_items i JOIN products p ON p.id = i.product_id WHERE i.sale_id = r.id) AS items
     FROM sales r LEFT JOIN staff st ON st.id = r.returned_by WHERE r.returns_sale_id = ? ORDER BY julianday(r.created_at)`,
    [sale.id],
  );
  const { data: askers } = useQuery<{ name: string }>('SELECT name FROM staff WHERE id = ?', [sale.cancel_asked_by]);
  const cancelled = returns.some((r) => r.return_all === 1);
  const waiting = !!sale.cancel_asked_at && !sale.cancel_answer && !cancelled;
  const when = parseDbTime(sale.created_at);
  const foreign = sale.paid_currency && sale.paid_amount != null && sale.paid_rate ? sale.paid_currency : null;
  const mobile = sale.mobile_by ? (sale.mobile_amount ?? 0) : 0; // the part by phone, next to cash
  const paid = sale.cash_given ?? sale.total - details.usedOwn;
  // Paid in other money: the change was given in that money too, as on the receipt.
  const change =
    foreign && sale.change_given
      ? Math.max(0, sale.paid_amount! - inPaidMoney(sale.total - details.usedOwn - mobile, currencyCode(), foreign, sale.paid_rate!))
      : (sale.change_given ?? 0);

  async function ask() {
    await saving.run(async () => {
      await askToCancel(sale.id, note);
      onMessage(t('The owner will see it on the Report.'));
      onClose();
    });
  }
  async function keepSale() {
    await saving.run(async () => {
      await refuseToCancel(sale.id);
      onMessage(t('The sale stays.'));
      onClose();
    });
  }

  return (
    <>
      <div className="sheet-header">
        <h2>
          {t('Sale')} {receiptCode(sale.id)}
        </h2>
        <button className="link-button" onClick={onClose}>
          {t('Close')}
        </button>
      </div>
      <p className="sheet-note">
        {sameDay(when, new Date()) ? t('Today') : formatDay(when)} {when.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · {sale.customer_name ?? t('Walk-in')}
        {sale.staff_name && ` · ${t('by {name}', { name: staffName(sale.staff_name) })}`}
      </p>
      {waiting && (
        <div className="ask-note">
          <strong>🙋 {isOwner ? t('{name} asks to cancel a sale', { name: staffName(askers[0]?.name ?? t('Cashier')) }) : t('You asked the owner to cancel this sale.')}</strong>
          {sale.cancel_note && <span>“{sale.cancel_note}”</span>}
        </div>
      )}
      <div className="sale-box">
        {lines.map((l) => (
          <Row
            key={l.id}
            label={
              <>
                <InlinePic product={l.product} /> {qtyNice(l.qty, l.product.unit)}
                {isMeasured(l.product) ? ' ' : '× '}
                {foodName(l.product.name)}
              </>
            }
            value={formatMoney(lineTotal(l.qty, l.unit_price))}
          />
        ))}
        <Row label={<b>{t('Total')}</b>} value={formatMoney(sale.total)} />
        {details.usedOwn > 0 && <Row label={t('Used the money they left')} value={formatMoney(details.usedOwn)} />}
        {mobile > 0 && <Row label={tWord(methodInfo(sale.mobile_by)?.label ?? '')} value={formatMoney(mobile)} />}
        {(foreign || paid > 0) && (
          <Row label={tWord(methodInfo(sale.paid_by)?.label ?? 'Cash')} value={foreign ? formatMoney(sale.paid_amount!, foreign) : formatMoney(paid)} />
        )}
        {change > 0 && <Row label={t('Change given')} value={formatMoney(change, foreign ?? currencyCode())} />}
        {details.owed > 0 && <Row label={t('Went on credit')} value={formatMoney(details.owed)} tone="c-amb" />}
      </div>
      {returns.map((r) => (
        <div className="sale-box back" key={r.id}>
          <Row
            label={r.return_all === 1 && returns.length === 1 ? t('Cancelled') : r.items}
            note={[formatTime(r.created_at), reasonShort(r.return_reason), r.by && staffName(r.by)].filter(Boolean).join(' · ')}
            value={formatMoney(r.total)}
            tone="c-neg"
          />
        </div>
      ))}
      {/* What was really sold in the end, as on the receipt and the Report. */}
      {returns.length > 0 && !cancelled && (
        <div className="sale-box">
          <Row label={<b>{t('New total')}</b>} value={formatMoney(sale.total + returns.reduce((sum, r) => sum + r.total, 0))} />
        </div>
      )}

      {receiptsOn && (
        <button className="secondary-button" onClick={() => onReceipt(sale.id)}>
          🧾 {t('Receipt')}
        </button>
      )}
      {!cancelled && isOwner && (
        <button className="outline-danger" onClick={onReturn}>
          ↩️ {t('Cancel or return items')}
        </button>
      )}
      {waiting && isOwner && (
        <button className="secondary-button" disabled={saving.busy} onClick={keepSale}>
          {t('No, keep it')}
        </button>
      )}
      {!cancelled && !isOwner && !waiting && (
        <>
          <h3>{t('Made a mistake?')}</h3>
          {sale.cancel_answer === 'no' && <p className="form-warning">{t('The owner said no and kept the sale.')}</p>}
          <input className="wide-input" maxLength={300} placeholder={t('Say what is wrong, e.g. I wrote this sale twice')} value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="primary-button" disabled={note.trim() === '' || saving.busy} onClick={ask}>
            🙋 {t('Ask the owner to cancel')}
          </button>
          <p className="sheet-note center">
            {t('Nothing changes until the owner says yes.')}
            {!workerPhone && ` ${t('Sharing one phone? The owner can switch user here with a PIN.')}`}
          </p>
        </>
      )}
    </>
  );
}

function ReturnView({ details, onBack, onDone, onMessage }: { details: SaleDetails; onBack: () => void; onDone: (d: Done) => void; onMessage: (text: string) => void }) {
  const { sale } = details;
  const lines = details.lines.filter((l) => l.left > 0);
  const [some, setSome] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [reason, setReason] = useState<ReturnReason>('mistake');
  const [keep, setKeep] = useState(false);
  // Given back the way it was paid, unless that way is switched off since.
  const [paidBy, setPaidBy] = useState<PaymentMethod>(() => payMethods().find((m) => m.id === sale.paid_by)?.id ?? 'cash');
  // A sale paid in other money (Sh.SL in a dollar shop) is given back in it,
  // at the rate of that sale. The owner can choose the shop's money instead.
  const other = sale.paid_currency && sale.paid_rate ? sale.paid_currency : null;
  const [inOther, setInOther] = useState(true);
  // Paid by mobile money and cash together: each part back the way it came, or
  // all of it in cash.
  const together = !!sale.mobile_by;
  const [asPaid, setAsPaid] = useState(together);
  const saving = useBusy();

  const picked = Object.fromEntries(lines.map((l) => [l.id, some ? Math.min(l.left, counts[l.id] ?? 0) : l.left]));
  const plan = planReturn(details, picked, keep);
  const client = !!sale.customer_id;
  const byMobile = asPaid ? plan.ways.mobile : 0;
  const rest = plan.giveBack - byMobile; // in cash, or all of it the way picked
  const otherAmount = other && inOther ? inPaidMoney(rest, currencyCode(), other, sale.paid_rate!) : null;
  const restText = otherAmount !== null ? formatMoney(otherAmount, other!) : formatMoney(rest);
  // What is given back, each way: "MTN MoMo UGX 10,000", "Cash UGX 4,500".
  const given = [
    ...(byMobile > 0 ? [{ by: sale.mobile_by!, text: formatMoney(byMobile) }] : []),
    ...(rest > 0 ? [{ by: together ? 'cash' : paidBy, text: restText }] : []),
  ];
  const nItems = plan.lines.reduce((sum, { line, qty }) => sum + (isMeasured(line.product) ? 1 : qty), 0);

  async function save() {
    await saving.run(async () => {
      try {
        await saveReturn({ saleId: sale.id, picked, reason, keep, paidBy: together ? 'cash' : paidBy, asPaid, otherAmount, expected: plan });
      } catch (error) {
        if (error instanceof SaleChangedError) {
          onMessage(t('This sale has just changed. Look again.'));
          onBack();
          return;
        }
        console.error('The sale could not be cancelled:', error);
        reportError(error, 'error', 'Cancel sale');
        onMessage(t('The change was not saved. Try again.'));
        return;
      }
      onDone({ ...plan, given, reason });
    });
  }

  return (
    <>
      <div className="sheet-header">
        <h2>{some ? t('What comes back?') : t('Cancel this sale?')}</h2>
        <button className="link-button" onClick={onBack}>
          {t('Back')}
        </button>
      </div>
      <div className="segmented">
        <button className={some ? '' : 'active'} onClick={() => setSome(false)}>
          {details.times > 0 ? t('All that is left') : t('Whole sale')}
        </button>
        <button className={some ? 'active' : ''} onClick={() => setSome(true)}>
          {t('Some items')}
        </button>
      </div>
      {some &&
        lines.map((l) => {
          const n = picked[l.id];
          const set = (qty: number) => setCounts((c) => ({ ...c, [l.id]: Math.min(l.left, Math.max(0, exactQty(qty))) }));
          const name = foodName(l.product.name);
          return (
            <div className="pick-back" key={l.id}>
              <ProductPic product={l.product} className="product-emoji small" />
              <span className="pick-back-name">
                {name}
                <small>{formatMoney(l.unit_price)}</small>
              </span>
              <div className="qty-controls">
                <button aria-label={t('Less {name}', { name })} disabled={n <= 0} onClick={() => set(n - stepFor(l.product))}>
                  −
                </button>
                {/* A tap on the number takes all of it (3.7 kg in steps of ¼ is many taps). */}
                <button className="qty-tap" onClick={() => set(n < l.left ? l.left : 0)}>
                  {t('{n} of {all}', { n: qtyShort(n, l.product.unit), all: qtyShort(l.left, l.product.unit) })}
                </button>
                <button aria-label={t('More {name}', { name })} disabled={n >= l.left} onClick={() => set(n + stepFor(l.product))}>
                  +
                </button>
              </div>
            </div>
          );
        })}

      <h3>{t('Why')}</h3>
      {RETURN_REASONS.map((r) => (
        <button key={r.id} className={reason === r.id ? 'reason active' : 'reason'} onClick={() => setReason(r.id)}>
          <span className="reason-icon">{r.icon}</span>
          <span>
            <b>{t(r.label)}</b>
            <small>{reasonNote(r, plan.lines.map((l) => l.line.product))}</small>
          </span>
        </button>
      ))}

      {plan.lines.length > 0 && (
        <>
          {plan.offBook > 0 || plan.kept > 0 || together ? (
            <div className="paid-split">
              {plan.offBook > 0 && (
                <div className="still-owed">
                  <span>{t('Taken off the credit')}</span>
                  <span>{formatMoney(plan.offBook)}</span>
                </div>
              )}
              {plan.kept > 0 && (
                <div className="still-owed">
                  <span>{t('Kept for them in the book')}</span>
                  <span>{formatMoney(plan.kept)}</span>
                </div>
              )}
              {together && given.length > 0 ? (
                given.map((g) => (
                  <div className="paid-now" key={g.by}>
                    <span>
                      {t('Give back')} · {tWord(methodInfo(g.by)?.label ?? 'Cash')}
                    </span>
                    <span>{g.text}</span>
                  </div>
                ))
              ) : (
                <div className="paid-now">
                  <span>{t('Give back')}</span>
                  <span>{restText}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="change-box">
              <span>{t('Give back to customer')}</span>
              <strong>{restText}</strong>
            </div>
          )}
          {client && plan.canKeep > 0 && (
            <div className="segmented extra-choice">
              <button className={keep ? '' : 'active'} onClick={() => setKeep(false)}>
                {t('Give it now')}
              </button>
              <button className={keep ? 'active' : ''} onClick={() => setKeep(true)}>
                {t('Keep in book')}
              </button>
            </div>
          )}
          {plan.giveBack > 0 && (
            <>
              {other && rest > 0 && (
                <div className="segmented cur extra-choice">
                  {[other, currencyCode()].map((c, i) => (
                    <button key={c} className={inOther === (i === 0) ? 'active' : ''} onClick={() => setInOther(i === 0)}>
                      <MoneySign code={c} /> {c === 'USD' ? t('Dollar') : currencySign(c)}
                    </button>
                  ))}
                </div>
              )}
              <h3>{t('How')}</h3>
              {together ? (
                <div className="segmented">
                  <button className={asPaid ? 'active' : ''} onClick={() => setAsPaid(true)}>
                    {t('The way they paid')}
                  </button>
                  <button className={asPaid ? '' : 'active'} onClick={() => setAsPaid(false)}>
                    {t('All in cash')}
                  </button>
                </div>
              ) : (
                <PayMethodPicker value={paidBy} onPick={setPaidBy} />
              )}
              <p className="sheet-note">
                {given.every((g) => g.by === 'cash')
                  ? t('If the customer never paid, give nothing back. The sale and its money still come off.')
                  : t('Send it from your own phone. The app only writes it down.')}
              </p>
            </>
          )}
        </>
      )}
      <button className="primary-button danger-fill" disabled={plan.lines.length === 0 || saving.busy} onClick={save}>
        {plan.all ? t('Cancel sale') : tn(nItems, 'Return {n} item', 'Return {n} items')}
        {plan.value > 0 && ` · ${formatMoney(plan.value)}`}
      </button>
    </>
  );
}

// "1" or "½ kg" without the unit twice: "½ of 2 kg" reads better than "½ kg of 2 kg".
const qtyShort = (qty: number, unit: string | null | undefined) => (qty === 0 ? '0' : qtyNice(qty, unit));

function DoneView({ done, saleId, receiptsOn, onReceipt, onSellAgain, onMessage, onClose }: Props & { done: Done }) {
  const ids = JSON.stringify(done.lines.map((l) => l.line.product.id));
  const { data: stock } = useQuery<{ id: string; on_hand: number }>(
    `SELECT p.id, COALESCE((SELECT SUM(qty_change) FROM stock_moves m WHERE m.product_id = p.id), 0) AS on_hand
     FROM products p WHERE p.id IN (SELECT value FROM json_each(?))`,
    [ids],
  );
  const { data: today } = useQuery<{ sales: number }>(`SELECT COALESCE(SUM(total), 0) AS sales FROM sales WHERE ${createdSince(periodStart(0))} AND datetime(created_at) >= ?`, [periodStart(0)]);
  const sales = today[0]?.sales;

  async function again() {
    // At today's price, and only what is still sold.
    const lines: CartLine[] = [];
    for (const { line, qty } of done.lines) {
      const product = await db.getOptional<CartLine['product']>('SELECT * FROM products WHERE id = ? AND archived_at IS NULL', [line.product.id]);
      if (product) lines.push({ product, qty });
    }
    if (onSellAgain(lines)) onClose();
    else onMessage(t('Pay or empty the cart first.'));
  }

  return (
    <>
      <div className="sheet-header">
        <span />
        <button className="link-button" onClick={onClose}>
          {t('Close')}
        </button>
      </div>
      <div className="done-tick">✓</div>
      <h2 className="done-title">{done.all ? t('Sale cancelled') : t('Items taken back')}</h2>
      <div className="sale-box">
        {done.given.map((g) => (
          <Row key={g.by} label={`${methodInfo(g.by)?.icon ?? '💵'} ${t('Give back')} · ${tWord(methodInfo(g.by)?.label ?? 'Cash')}`} value={g.text} tone="c-neg" />
        ))}
        {done.offBook > 0 && <Row label={`📒 ${t('Taken off the credit')}`} value={formatMoney(done.offBook)} />}
        {done.kept > 0 && <Row label={`📒 ${t('Kept for them in the book')}`} value={formatMoney(done.kept)} />}
        {done.reason !== 'broken' &&
          done.lines.map(({ line, qty }) => {
            const now = stock.find((s) => s.id === line.product.id)?.on_hand;
            if (now === undefined || !hasStock(line.product)) return null;
            return (
              <Row
                key={line.id}
                label={<><InlinePic product={line.product} /> {foodName(line.product.name)}</>}
                note={t('back in stock')}
                value={`${stockText(now - qty, line.product.unit)} → ${stockText(now, line.product.unit)}`}
                tone="c-pos"
              />
            );
          })}
        {sales !== undefined && <Row label={`📊 ${t('Sales today')}`} value={`${moneyNumber(sales + done.value)} → ${moneyNumber(sales)}`} />}
      </div>
      {/* Only a wrong sale is rung up again. */}
      {done.reason === 'mistake' && (
        <button className="primary-button" onClick={() => void again()}>
          🛒 {t('Sell it again, corrected')}
        </button>
      )}
      {receiptsOn && (
        <button className="secondary-button" onClick={() => onReceipt(saleId)}>
          🧾 {t('Send or print the new receipt')}
        </button>
      )}
      {done.reason === 'mistake' && <p className="sheet-note center">{t('“Sell it again” puts the same items in the cart, so you only fix what was wrong.')}</p>}
    </>
  );
}
