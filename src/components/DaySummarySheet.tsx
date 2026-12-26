import { InlinePic } from './ProductPic';
import { staffName } from '../lib/staffName';
import { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@powersync/react';
import { OLD_DEBT } from '../sales/saleMoney';
import { shopId } from '../db/database';
import type { Shop } from '../db/schema';
import { createdSince, dayStart, formatDay, sameDay, toDbTime } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { methodInfo, methodsForReport } from '../lib/payments';
import { useSession } from '../session/SessionContext';
import { qtyNice } from '../lib/units';
import { t, tn, tWord } from '../i18n/i18n';
import { foodName } from '../lib/foodNames';
import { countsSql, creditSql, moneyInSql } from '../sales/saleMoney';
import { NO_COST_SQL, meatNoCostText, noCostText } from '../sales/noCost';
import { useCosts } from '../costs/useCosts';
import { profitLabel, useDayProfit } from '../meat/MeatReport';
import { sellsWithoutStock } from '../meat/noStock';
import { useOpenOrders } from '../restaurant/PayLater';

type Totals = { count: number; sales: number; credit_given: number };
type MoneyRow = { paid_by: string; amount: number };
type StaffRow = { staff_id: string | null; name: string | null; count: number; amount: number };
type ItemRow = { product_id: string; name: string; emoji: string | null; photo: string | null; unit: string | null; qty: number };

// "Today's summary" (or any day picked on the calendar): one page for the end of the day, to read, share on
// WhatsApp or print. Everything comes from this phone's data, so it works offline.
export function DaySummarySheet({ day, restaurant = false, onClose }: { day: Date; restaurant?: boolean; onClose: () => void }) {
  const { isOwner } = useSession(); // profit and staff are only for the owner
  // From midnight at the start of the day to midnight at its end.
  const start = useMemo(() => toDbTime(dayStart(day)), [day]);
  const end = useMemo(() => toDbTime(dayStart(day, 1)), [day]);

  const { data: shops } = useQuery<Shop>('SELECT * FROM shops ORDER BY id = ? DESC LIMIT 1', [shopId()]);
  const { data: totalsRows } = useQuery<Totals>(
    `SELECT COALESCE(SUM(${countsSql()}), 0) AS count,
            COALESCE(SUM(total), 0) AS sales,
            COALESCE(SUM(${creditSql()}), 0) AS credit_given
     FROM sales s WHERE ${createdSince(start)} AND datetime(created_at) >= ? AND datetime(created_at) < ?`,
    [end, start, end],
  );
  // Money that came in, per method: what was kept from sales plus credit paid back.
  const { data: money } = useQuery<MoneyRow>(
    `SELECT paid_by, SUM(amount) AS amount FROM (
       ${moneyInSql(`${createdSince(start)} AND datetime(created_at) >= ? AND datetime(created_at) < ?`)}
       UNION ALL
       SELECT paid_by, -amount AS amount FROM credit_entries WHERE sale_id IS NULL AND paid_by IS NOT '${OLD_DEBT}' AND ${createdSince(start)} AND datetime(created_at) >= ? AND datetime(created_at) < ?
     ) GROUP BY paid_by`,
    [start, end, start, end, start, end],
  );
  // Money given back for cancelled sales and items brought back, per method
  // (already taken off in `money` above).
  const { data: backRows } = useQuery<MoneyRow>(
    `SELECT paid_by, -SUM(amount) AS amount
     FROM (${moneyInSql(`returns_sale_id IS NOT NULL AND ${createdSince(start)} AND datetime(created_at) >= ? AND datetime(created_at) < ?`)})
     GROUP BY paid_by HAVING SUM(amount) <> 0`,
    [start, end, start, end],
  );
  const { data: profitRows } = useQuery<{ profit: number; unknown_qty: number }>(
    `SELECT COALESCE(SUM(i.qty * (i.unit_price - i.unit_cost)), 0) AS profit, ${NO_COST_SQL} AS unknown_qty
     FROM sales s CROSS JOIN sale_items i ON i.sale_id = s.id
     LEFT JOIN products p ON p.id = i.product_id
     WHERE ${createdSince(start, 's.created_at')} AND datetime(s.created_at) >= ? AND datetime(s.created_at) < ?`,
    [start, end],
  );
  // Restaurant: costs paid in cash came out of the drawer (see src/costs/).
  const { data: spentRows } = useQuery<{ cash: number }>(
    `SELECT COALESCE(SUM(amount), 0) AS cash FROM expenses
     WHERE paid_by = 'cash' AND datetime(COALESCE(paid_at, created_at)) >= ? AND datetime(COALESCE(paid_at, created_at)) < ?`,
    [start, end],
  );
  // ... and costs paid by mobile money (MTN MoMo, Airtel Money ...) came off the phone.
  const { data: mobileRows } = useQuery<{ paid_by: string; amount: number }>(
    `SELECT paid_by, SUM(amount) AS amount FROM expenses
     WHERE paid_by NOT IN ('cash', 'owed') AND datetime(COALESCE(paid_at, created_at)) >= ? AND datetime(COALESCE(paid_at, created_at)) < ?
     GROUP BY paid_by`,
    [start, end],
  );
  const costs = useCosts(start, end);
  // Restaurant, today: tables that ate but did not pay yet are not in the
  // sales, so closing the day shows them.
  const waiting = useOpenOrders();
  const showWaiting = restaurant && sameDay(day, new Date()) && waiting.length > 0;
  const notPaid = waiting.reduce((sum, o) => sum + o.total, 0);
  const { data: byStaff } = useQuery<StaffRow>(
    `SELECT s.staff_id, st.name, SUM(${countsSql()}) AS count, SUM(s.total) AS amount
     FROM sales s LEFT JOIN staff st ON st.id = s.staff_id
     WHERE ${createdSince(start, 's.created_at')} AND datetime(s.created_at) >= ? AND datetime(s.created_at) < ?
     GROUP BY s.staff_id HAVING SUM(${countsSql()}) > 0 OR SUM(s.total) <> 0
     ORDER BY amount DESC`,
    [end, start, end, end],
  );
  const { data: items } = useQuery<ItemRow>(
    `SELECT i.product_id, p.name, p.emoji, p.photo, p.unit, SUM(i.qty) AS qty
     -- CROSS JOIN: read the sales of the period first, then only their items
     FROM sales s
     CROSS JOIN sale_items i ON i.sale_id = s.id
     CROSS JOIN products p ON p.id = i.product_id
     WHERE ${createdSince(start, 's.created_at')} AND datetime(s.created_at) >= ? AND datetime(s.created_at) < ?
     GROUP BY i.product_id HAVING SUM(i.qty) > 0.0001
     ORDER BY qty DESC, p.name`,
    [start, end],
  );

  const shopName = shops[0]?.name ?? t('My Shop');
  const totals = totalsRows[0] ?? { count: 0, sales: 0, credit_given: 0 };
  const cashSpent = spentRows[0]?.cash ?? 0;
  // A restaurant's profit takes off its costs, like on the Report.
  // A meat shop's too, but over 7 days: an animal sells longer than one day.
  const meat = !restaurant && sellsWithoutStock();
  const meatProfit = useDayProfit(day);
  const profit = restaurant ? costs.profit : meat ? meatProfit.profit.profit : (profitRows[0]?.profit ?? 0);
  // Not shown at all when a meat shop has written nothing to work it out from.
  const showProfit = isOwner && (!meat || !meatProfit.nothing);
  const profitName = meat && meatProfit.week ? profitLabel(true) : '';
  // "Profit 0" is not true when nobody typed what the goods cost: say so.
  const noCost = !isOwner || restaurant ? 0 : meat ? meatProfit.profit.counted.noCost : (profitRows[0]?.unknown_qty ?? 0);
  const noCostNote = (meat ? meatNoCostText : noCostText)(noCost);

  const moneyFor = (id: string) => money.find((m) => m.paid_by === id)?.amount ?? 0;
  const backFor = (id: string) => backRows.find((m) => m.paid_by === id)?.amount ?? 0;
  const inDrawer = moneyFor('cash') - cashSpent;
  // Only for the owner: the drawer must add up for a cashier, but what was
  // paid by phone (staff pay ...) is not for them to see.
  const mobileSpent = isOwner ? mobileRows.reduce((sum, r) => sum + r.amount, 0) : 0;
  const mobileIn = money.filter((m) => m.paid_by && m.paid_by !== 'cash').reduce((sum, m) => sum + m.amount, 0);
  const methods = methodsForReport(money.filter((m) => m.amount).map((m) => m.paid_by));
  // "Today · Wed 16 Dec" for today, just "Mon 15 Dec" for another day.
  const title = sameDay(day, new Date()) ? `${t('Today')} · ${formatDay(day)}` : formatDay(day);
  const salesWord = (n: number) => tn(n, '{n} sale', '{n} sales');

  // The same summary as a short text message, for WhatsApp.
  function summaryText() {
    const lines = [`*${shopName} · ${title}*`, `${t('Sales')}: ${formatMoney(totals.sales)} (${salesWord(totals.count)})`];
    if (showProfit) lines.push(`${profitName || t('Profit')}: ${formatMoney(profit)}`);
    if (noCost > 0) lines.push(`_${noCostNote}_`);
    lines.push('');
    for (const m of methods) lines.push(`${tWord(m.label)}: ${formatMoney(moneyFor(m.id))}`);
    lines.push(`${t('Sold on credit')}: ${formatMoney(totals.credit_given)}`);
    if (showWaiting) lines.push(`${t('Not paid yet')}: ${formatMoney(notPaid)} (${tn(waiting.length, '{n} order', '{n} orders')})`);
    for (const b of backRows) lines.push(`${t('Given back to customers')} · ${tWord(methodInfo(b.paid_by)?.label ?? '')}: ${formatMoney(b.amount)}`);
    if (cashSpent > 0) lines.push(`${t('Taken from the drawer for costs')}: ${formatMoney(cashSpent)}`);
    lines.push(`${t('Cash in the drawer')}: ${formatMoney(inDrawer)}`);
    if (mobileSpent > 0) lines.push(`${t('Paid by mobile money')}: ${formatMoney(mobileSpent)}`);
    if (isOwner && byStaff.length > 0) {
      lines.push('');
      for (const s of byStaff) lines.push(`${s.name ? staffName(s.name) : t('Unknown')}: ${formatMoney(s.amount)} (${salesWord(s.count)})`);
    }
    if (items.length > 0) {
      const top = items.slice(0, 5).map((i) => `${foodName(i.name)} ${qtyNice(i.qty, i.unit)}`);
      const more = items.length > 5 ? ` ${t('+{n} more', { n: items.length - 5 })}` : '';
      lines.push('', `${t('Items')}: ${top.join(', ')}${more}`);
    }
    return lines.join('\n');
  }

  function shareOnWhatsApp() {
    // wa.me opens WhatsApp with the message ready; you pick who to send it to.
    window.open(`https://wa.me/?text=${encodeURIComponent(summaryText())}`, '_blank');
  }

  // createPortal puts the page straight inside <body>, so printing can hide
  // the rest of the app (see @media print in styles.css).
  return createPortal(
    <div className="sheet-backdrop summary-portal" onClick={onClose}>
      <div className="sheet print-area" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{title}</h2>
          <button className="link-button no-print" onClick={onClose}>
            {t('Close')}
          </button>
        </div>

        <div className="summary-total">
          <small>{shopName} · {t('total sales')}</small>
          <strong>{formatMoney(totals.sales)}</strong>
          <span>
            {salesWord(totals.count)}
            {showProfit && !profitName && (
              <>
                {' '}
                · {t('profit')} <b className={profit < 0 ? 'c-neg' : 'c-pos'}>{formatMoney(profit)}</b>
              </>
            )}
          </span>
          {showProfit && profitName && (
            <span>
              {profitName} <b className={profit < 0 ? 'c-neg' : 'c-pos'}>{formatMoney(profit)}</b>
            </span>
          )}
        </div>
        {noCost > 0 && <p className="sheet-note center">{noCostNote}</p>}

        <h3>{t('Money in')}</h3>
        {methods.map((m) => (
          <div className="history-row" key={m.id}>
            <span>
              {m.icon} {tWord(m.label)}
            </span>
            <strong>{formatMoney(moneyFor(m.id))}</strong>
          </div>
        ))}
        <div className="history-row">
          <span>📒 {t('Sold on credit')}</span>
          <strong className="c-amb">{formatMoney(totals.credit_given)}</strong>
        </div>
        {showWaiting && (
          <div className="history-row">
            <span>
              🕒 {t('Not paid yet')}
              <small>{tn(waiting.length, '{n} order', '{n} orders')}</small>
            </span>
            <strong className="c-amb">{formatMoney(notPaid)}</strong>
          </div>
        )}

        <h3>{t('Cash in the drawer')}</h3>
        {(cashSpent > 0 || backFor('cash') > 0) && (
          <div className="history-row">
            <span>{t('Cash taken in')}</span>
            <strong>{formatMoney(moneyFor('cash') + backFor('cash'))}</strong>
          </div>
        )}
        {backFor('cash') > 0 && (
          <div className="history-row">
            <span>{t('Given back to customers')}</span>
            <strong className="c-neg">− {formatMoney(backFor('cash'))}</strong>
          </div>
        )}
        {cashSpent > 0 && (
          <>
            <div className="history-row">
              <span>{t('Taken from the drawer for costs')}</span>
              <strong className="c-neg">− {formatMoney(cashSpent)}</strong>
            </div>
          </>
        )}
        <div className="history-row">
          <span>
            {t('Should be in the drawer')}
            <small>{cashSpent > 0 ? t('cash sales − change + credit paid back in cash − costs paid in cash') : t('cash sales − change + credit paid back in cash')}</small>
          </span>
          <strong>{formatMoney(inDrawer)}</strong>
        </div>
        {inDrawer < 0 && <p className="sheet-note">{t('More cash went out than came in. The rest was from money you had before.')}</p>}

        {backRows
          .filter((b) => b.paid_by !== 'cash')
          .map((b) => (
            <div key={b.paid_by}>
              <h3>
                {methodInfo(b.paid_by)?.icon} {tWord(methodInfo(b.paid_by)?.label ?? '')}
              </h3>
              <div className="history-row">
                <span>{t('Came in')}</span>
                <strong>{formatMoney(moneyFor(b.paid_by) + b.amount)}</strong>
              </div>
              <div className="history-row">
                <span>{t('Given back to customers')}</span>
                <strong className="c-neg">− {formatMoney(b.amount)}</strong>
              </div>
            </div>
          ))}

        {mobileSpent > 0 && (
          <>
            <h3>📱 {t('Mobile money')}</h3>
            <div className="history-row">
              <span>{t('Mobile money sales')}</span>
              <strong>{formatMoney(mobileIn)}</strong>
            </div>
            <div className="history-row">
              <span>{t('Paid by mobile money')}</span>
              <strong className="c-neg">− {formatMoney(mobileSpent)}</strong>
            </div>
            <div className="history-row">
              <span>{t('Left on the phone from today')}</span>
              <strong>{formatMoney(mobileIn - mobileSpent)}</strong>
            </div>
          </>
        )}

        {isOwner && (
          <>
            <h3>{t('By staff')}</h3>
            {byStaff.length === 0 && <p className="sheet-note">{t('No sales yet today.')}</p>}
            {byStaff.map((s) => (
              <div className="history-row" key={s.staff_id ?? 'unknown'}>
                <span>
                  {s.name ? staffName(s.name) : t('Unknown')}
                  <small>{salesWord(s.count)}</small>
                </span>
                <strong>{formatMoney(s.amount)}</strong>
              </div>
            ))}
          </>
        )}

        <h3>{t('Items sold')}</h3>
        {items.length === 0 && <p className="sheet-note">{t('Nothing sold yet today.')}</p>}
        {items.map((i) => (
          <div className="history-row" key={i.product_id}>
            <span>
              <span>
                <InlinePic product={i} /> {foodName(i.name)}
              </span>
            </span>
            <strong>{qtyNice(i.qty, i.unit)}</strong>
          </div>
        ))}

        <div className="row-buttons summary-buttons no-print">
          <button className="primary-button" onClick={shareOnWhatsApp}>
            {t('Share on WhatsApp')}
          </button>
          <button className="secondary-button" onClick={() => window.print()}>
            {t('Print / PDF')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
