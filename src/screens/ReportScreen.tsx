import { InlinePic } from '../components/ProductPic';
import { staffName } from '../lib/staffName';
import { useMemo, useState } from 'react';
import { useQuery } from '@powersync/react';
import { OLD_DEBT } from '../sales/saleMoney';
import { CalendarSheet } from '../components/CalendarSheet';
import { DaySummarySheet } from '../components/DaySummarySheet';
import { FitMoney } from '../components/FitMoney';
import { formatMoney, moneyNumber } from '../lib/money';
import { createdSince, dayStart, parseDbTime, formatDay, formatDayYear, formatTime, monthShort, periodStart, sameDay, thisDay, toDbTime } from '../lib/dates';
import { methodInfo, methodsForReport } from '../lib/payments';
import { useSession } from '../session/SessionContext';
import { itemLabelSql, qtyNice } from '../lib/units';
import { t, tn, tWord } from '../i18n/i18n';
import { RestaurantReport } from '../restaurant/RestaurantReport';
import { foodName } from '../lib/foodNames';
import { ReceiptSheet } from '../receipts/ReceiptSheet';
import { countsSql, creditSql, moneyInSql, owedSql, paidParts } from '../sales/saleMoney';
import { NO_COST_SQL, noCostText } from '../sales/noCost';
import { SaleSheet } from '../sales/SaleSheet';
import { RETURN_REASONS, reasonShort } from '../sales/returnReasons';
import { refuseToCancel } from '../sales/saveReturn';
import type { CartLine } from '../cart/useCart';
import { receiptSettings } from '../receipts/receiptSettings';
import { useCosts } from '../costs/useCosts';
import { CostsScreen } from '../costs/CostsScreen';
import { CostSheet } from '../costs/CostSheets';
import { MeatProfitCard } from '../meat/MeatReport';
import { sellsWithoutStock } from '../meat/noStock';

// The periods you can pick, and how many days back each one starts.
const PERIODS = [
  { id: 'today', label: 'Today', daysBack: 0, before: 'yesterday' },
  { id: 'week', label: '7 days', daysBack: 6, before: 'the 7 days before' },
  { id: 'month', label: '30 days', daysBack: 29, before: 'the 30 days before' },
  { id: 'day', label: 'Day', daysBack: 0, before: 'the day before' }, // a day picked on the calendar
] as const;
// "No end": for Today, 7 days and 30 days the report runs up to now.
const NO_END = '9999-12-31';

type Summary = { count: number; sales: number; credit_given: number };
// "Cash", or for a sale paid both ways "MTN MoMo 10,000 + Cash 4,500".
function paidWith(s: { total: number; paid_by: string; mobile_by: string | null; mobile_amount: number | null; book_change: number | null }) {
  const name = (id: string) => tWord(methodInfo(id)?.label ?? '');
  if (!s.mobile_by) return name(s.paid_by);
  return paidParts(s, s.total - (s.book_change ?? 0))
    .map((p) => `${name(p.by)} ${moneyNumber(Math.abs(p.amount))}`)
    .join(' + ');
}

type MoneyRow = { paid_by: string; amount: number };
type ProfitRow = { profit: number; unknown_qty: number };
type TopRow = {
  product_id: string;
  name: string;
  emoji: string | null;
  photo: string | null;
  unit: string | null;
  qty: number;
  amount: number;
};
type StaffRow = {
  staff_id: string | null;
  name: string | null;
  count: number;
  amount: number;
};
type RecentRow = {
  id: string;
  staff_name: string | null;
  items: string | null;
  total: number;
  paid_by: string;
  mobile_by: string | null;
  mobile_amount: number | null;
  book_change: number | null;
  created_at: string;
  customer_name: string | null;
  // New credit on this sale (+ the client owes it, − they left extra);
  // their own money used up on it is not counted.
  owed: number;
  returns_sale_id: string | null; // set: this row takes back a sale of an earlier day
  sold_at: string | null; // when that sale was made
  back: number; // how much of this sale was taken back since
  off_book: number; // how much of that came off what the client owed
  back_reasons: number; // how many different reasons
  back_at: string | null;
  back_reason: string | null;
  back_items: string | null;
  cancelled: number; // 1: nothing of it is left
  asked: number; // 1: a cashier asked to cancel it
};
type BackRow = { reason: string; staff_id: string | null; name: string | null; count: number; amount: number };
type AskRow = { id: string; total: number; paid_by: string; mobile_by: string | null; mobile_amount: number | null; book_change: number | null; created_at: string; cancel_note: string | null; asker: string | null; customer_name: string | null; items: string | null };

// How many products of a sale show before "+N more".
const SHOWN_ITEMS = 2;

// The products of one recent sale: "2× Bread, 1× Water" and, when there are
// more, a "+3 more" button that opens the whole list (one product per line).
function SaleItems({ items }: { items: string }) {
  const [open, setOpen] = useState(false);
  const parts = items.split(', ');
  if (parts.length <= SHOWN_ITEMS) return <span className="sale-items">{items}</span>;
  if (open) {
    return (
      <span className="sale-items-list">
        {parts.map((part, n) => (
          <span key={n}>{part}</span>
        ))}
        <button className="more-items" onClick={(e) => (e.stopPropagation(), setOpen(false))}>
          {t('Show less')}
        </button>
      </span>
    );
  }
  return (
    <span className="sale-items">
      {parts.slice(0, SHOWN_ITEMS).join(', ')}{' '}
      <button className="more-items" onClick={(e) => (e.stopPropagation(), setOpen(true))}>
        {t('+{n} more', { n: parts.length - SHOWN_ITEMS })}
      </button>
    </span>
  );
}

// The Report tab. Everything is worked out from the sales saved on this
// phone, so it works offline. Each useQuery re-runs by itself after a sale.
// onSellAgain: puts the items of a cancelled sale in the cart and opens Sell.
export function ReportScreen({ restaurant = false, onSellAgain = () => false }: { restaurant?: boolean; onSellAgain?: (lines: CartLine[]) => boolean }) {
  const [periodId, setPeriodId] = useState<string>('today');
  const [showSummary, setShowSummary] = useState(false);
  // The day picked on the calendar (midnight), and whether the calendar is open.
  const [pickedDay, setPickedDay] = useState(() => dayStart(new Date()));
  const [showCalendar, setShowCalendar] = useState(false);
  // A past sale's receipt, to send on WhatsApp or print again.
  const [receiptOf, setReceiptOf] = useState<string | null>(null);
  const receiptsOn = receiptSettings().on;
  // A sale opened to look at, or to cancel (shops only, not restaurants).
  const [openSale, setOpenSale] = useState<string | null>(null);
  // Restaurant costs (owner only): the Costs page, the Add a cost form, and a short message after saving.
  const [showCosts, setShowCosts] = useState(false);
  const [addingCost, setAddingCost] = useState(false);
  const [toast, setToast] = useState('');
  function showMessage(text: string) {
    setToast(text);
    window.setTimeout(() => setToast(''), 2500);
  }
  // Cashiers can see sales but not profit.
  const { isOwner } = useSession();
  const period = PERIODS.find((p) => p.id === periodId)!;
  const isDay = periodId === 'day';
  const isToday = sameDay(pickedDay, new Date());

  // useMemo: work out the times only when the period or day changes (or midnight passes).
  // start/end: the period shown. prevStart: the same length of time just
  // before it, to compare with (today vs yesterday). It ends at start.
  const today = thisDay();
  const { start, end, prevStart } = useMemo(() => {
    if (isDay) {
      return {
        start: toDbTime(pickedDay),
        end: toDbTime(dayStart(pickedDay, 1)),
        prevStart: toDbTime(dayStart(pickedDay, -1)),
      };
    }
    return { start: periodStart(period.daysBack), end: NO_END, prevStart: periodStart(period.daysBack * 2 + 1) };
  }, [isDay, pickedDay, period.daysBack, today]);

  // Pick a day on the calendar (or with the ‹ › arrows).
  function pickDay(day: Date) {
    setPickedDay(dayStart(day));
    setPeriodId('day');
    setShowCalendar(false);
  }

  // 1. How many sales, how much they came to, and how much went on credit.
  const { data: summaryRows } = useQuery<Summary>(
    `SELECT COALESCE(SUM(${countsSql()}), 0) AS count,
            COALESCE(SUM(total), 0) AS sales,
            -- new credit only: a client's own money used up is not "sold on credit"
            COALESCE(SUM(${creditSql()}), 0) AS credit_given
     FROM sales s WHERE ${createdSince(start)} AND datetime(created_at) >= ? AND datetime(created_at) < ?`,
    [end, start, end],
  );

  // 1b. Sales in the period before, for the "▲ UGX 12k more than yesterday" line.
  const { data: prevRows } = useQuery<{ sales: number }>(
    `SELECT COALESCE(SUM(total), 0) AS sales FROM sales WHERE ${createdSince(prevStart)} AND datetime(created_at) >= ? AND datetime(created_at) < ?`,
    [prevStart, start],
  );

  // 2. Money that actually came in, per payment method: what was kept from
  //    sales (total minus what went in the book) plus credit paid back.
  const { data: money } = useQuery<MoneyRow>(
    `SELECT paid_by, SUM(amount) AS amount FROM (
       ${moneyInSql(`${createdSince(start)} AND datetime(created_at) >= ? AND datetime(created_at) < ?`)}
       UNION ALL
       SELECT paid_by, -amount AS amount FROM credit_entries
       WHERE sale_id IS NULL AND paid_by IS NOT '${OLD_DEBT}' AND ${createdSince(start)} AND datetime(created_at) >= ? AND datetime(created_at) < ?
     ) GROUP BY paid_by`,
    [start, end, start, end, start, end],
  );

  // 3. Profit = (selling price - buying price) x how many, for each item sold.
  //    Items without a buying price are left out and counted separately.
  const { data: profitRows } = useQuery<ProfitRow>(
    `SELECT COALESCE(SUM(i.qty * (i.unit_price - i.unit_cost)), 0) AS profit,
            ${NO_COST_SQL} AS unknown_qty
     FROM sales s CROSS JOIN sale_items i ON i.sale_id = s.id
     LEFT JOIN products p ON p.id = i.product_id
     WHERE ${createdSince(start, 's.created_at')} AND datetime(s.created_at) >= ? AND datetime(s.created_at) < ?`,
    [start, end],
  );

  // A meat shop has no stock, so what was sold is listed whole, with the kg and the money.
  const meat = !restaurant && sellsWithoutStock();

  // 4. The five products that brought in the most money (a meat shop: all).
  const { data: top } = useQuery<TopRow>(
    `SELECT i.product_id, p.name, p.emoji, p.photo, p.unit, SUM(i.qty) AS qty, SUM(i.qty * i.unit_price) AS amount
     -- CROSS JOIN: read the sales of the period first, then only their items
     FROM sales s
     CROSS JOIN sale_items i ON i.sale_id = s.id
     CROSS JOIN products p ON p.id = i.product_id
     WHERE ${createdSince(start, 's.created_at')} AND datetime(s.created_at) >= ? AND datetime(s.created_at) < ?
     GROUP BY i.product_id HAVING SUM(i.qty) > 0.0001
     ORDER BY amount DESC
     LIMIT ?`,
    [start, end, meat ? 500 : 5],
  );

  // 5. Sales by staff: how much each person sold (empty name = unknown,
  //    for sales made before we saved who made them).
  const { data: byStaff } = useQuery<StaffRow>(
    `SELECT s.staff_id, st.name, SUM(${countsSql()}) AS count, SUM(s.total) AS amount
     FROM sales s LEFT JOIN staff st ON st.id = s.staff_id
     WHERE ${createdSince(start, 's.created_at')} AND datetime(s.created_at) >= ? AND datetime(s.created_at) < ?
     GROUP BY s.staff_id HAVING SUM(${countsSql()}) > 0 OR SUM(s.total) <> 0
     ORDER BY amount DESC`,
    [end, start, end, end],
  );

  // 5b. Sales cancelled and items brought back in this period: why, and who
  //     had made those sales.
  const { data: backs } = useQuery<BackRow>(
    `SELECT s.return_reason AS reason, s.staff_id, st.name, COUNT(*) AS count, -SUM(s.total) AS amount
     FROM sales s LEFT JOIN staff st ON st.id = s.staff_id
     WHERE s.returns_sale_id IS NOT NULL AND ${createdSince(start, 's.created_at')} AND datetime(s.created_at) >= ? AND datetime(s.created_at) < ?
     GROUP BY s.return_reason, s.staff_id`,
    [start, end],
  );

  // 5c. Sales a cashier asked to cancel, of any day, until the owner answers.
  const { data: asks } = useQuery<AskRow>(
    `SELECT s.id, s.total, s.paid_by, s.mobile_by, s.mobile_amount, s.book_change, s.created_at, s.cancel_note, a.name AS asker, c.name AS customer_name,
            (SELECT group_concat(${itemLabelSql()}, ', ') FROM sale_items i JOIN products p ON p.id = i.product_id WHERE i.sale_id = s.id) AS items
     FROM sales s LEFT JOIN staff a ON a.id = s.cancel_asked_by LEFT JOIN customers c ON c.id = s.customer_id
     WHERE s.cancel_asked_at > '' AND s.cancel_answer IS NULL -- (> '' uses the index, IS NOT NULL doesn't)
     ORDER BY julianday(s.cancel_asked_at) LIMIT 20`,
  );

  // 6. The last ten sales (or all sales of a picked day), with the client's name (empty for walk-ins)
  //    and who made the sale.
  const { data: recent } = useQuery<RecentRow>(
    `SELECT s.id, s.total, s.paid_by, s.mobile_by, s.mobile_amount, s.book_change, s.created_at, ${owedSql()} AS owed,
            c.name AS customer_name, st.name AS staff_name,
            (SELECT group_concat(${itemLabelSql()}, ', ')
             FROM sale_items i JOIN products p ON p.id = i.product_id
             WHERE i.sale_id = s.id) AS items,
            s.returns_sale_id, o.created_at AS sold_at,
            COALESCE((SELECT -SUM(r.total) FROM sales r WHERE r.returns_sale_id = s.id), 0) AS back,
            -- what came off the client's debt with it: no longer owed
            COALESCE((SELECT -SUM(e.amount) FROM sales r JOIN credit_entries e ON e.sale_id = r.id AND e.paid_by IS NULL
             WHERE r.returns_sale_id = s.id), 0) AS off_book,
            (SELECT COUNT(DISTINCT r.return_reason) FROM sales r WHERE r.returns_sale_id = s.id) AS back_reasons,
            (SELECT MAX(r.created_at) FROM sales r WHERE r.returns_sale_id = s.id) AS back_at,
            (SELECT r.return_reason FROM sales r WHERE r.returns_sale_id = s.id ORDER BY julianday(r.created_at) DESC LIMIT 1) AS back_reason,
            (SELECT group_concat(${itemLabelSql()}, ', ') FROM sales r JOIN sale_items i ON i.sale_id = r.id JOIN products p ON p.id = i.product_id
             WHERE r.returns_sale_id = s.id) AS back_items,
            EXISTS (SELECT 1 FROM sales r WHERE r.returns_sale_id = s.id AND r.return_all = 1) AS cancelled,
            (s.cancel_asked_at IS NOT NULL AND s.cancel_answer IS NULL) AS asked
     FROM sales s
     LEFT JOIN sales o ON o.id = s.returns_sale_id
     LEFT JOIN customers c ON c.id = s.customer_id
     LEFT JOIN staff st ON st.id = s.staff_id
     WHERE ${createdSince(start, 's.created_at')} AND datetime(s.created_at) >= ? AND datetime(s.created_at) < ?
       -- taken back in the same period: shown on the sale itself
       AND (s.returns_sale_id IS NULL OR datetime(o.created_at) < ?)
     ORDER BY julianday(s.created_at) DESC
     LIMIT ?`,
    [start, end, start, isDay ? 500 : 10], // a picked day shows all its sales, the others the last ten
  );

  // A restaurant's profit takes off its costs too (see src/costs/useCosts.ts).
  const costs = useCosts(start, end);
  const withCosts = (restaurant || meat) && isOwner;

  const summary = summaryRows[0] ?? { count: 0, sales: 0, credit_given: 0 };
  const profit = profitRows[0] ?? { profit: 0, unknown_qty: 0 };
  const moneyIn = money.reduce((sum, m) => sum + m.amount, 0);
  // A restaurant owner sees the profit after costs (the same as on the Profit after costs card).
  const shownProfit = restaurant && isOwner ? costs.profit : profit.profit;

  // Bars by money, so kg products and pieces can be compared.
  const topMax = Math.max(1, ...top.map((row) => row.amount));
  const staffMax = Math.max(1, ...byStaff.map((s) => s.amount));
  // Up or down compared with the period before.
  const prevSales = prevRows[0]?.sales ?? 0;
  // In money, not percent: "▲ UGX 12k more than yesterday". Hidden when both are 0.
  const change = prevSales > 0 || summary.sales > 0 ? summary.sales - prevSales : null;

  // Cancelled and returned: by reason, and by who made the sale.
  const backTotal = backs.reduce((sum, b) => sum + b.amount, 0);
  const backBy = (key: (b: BackRow) => string, id: string) =>
    backs.filter((b) => key(b) === id).reduce((sum, b) => ({ count: sum.count + b.count, amount: sum.amount + b.amount }), { count: 0, amount: 0 });
  const backStaff = [...new Map(backs.map((b) => [b.staff_id ?? '', b.name])).entries()]
    .map(([id, name]) => ({ id, name, ...backBy((b) => b.staff_id ?? '', id) }))
    .sort((a, b) => b.amount - a.amount);

  const toastBox = toast && <div className="toast">{toast}</div>;
  if (showCosts && withCosts) {
    return (
      <>
        <CostsScreen startOn={periodId} day={isDay ? pickedDay : null} onBack={() => setShowCosts(false)} onMessage={showMessage} />
        {toastBox}
      </>
    );
  }

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>{t('Report')}</h1>
        <p>
          {tn(summary.count, '{n} sale', '{n} sales')} ·{' '}
          {isDay ? (isToday ? t('today') : formatDay(pickedDay)) : t(period.label).toLowerCase()}
        </p>
        <div className="hero-seg four">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              className={p.id === periodId ? 'active' : ''}
              // 📅 Day opens the calendar; the others switch straight away.
              onClick={() => (p.id === 'day' ? setShowCalendar(true) : setPeriodId(p.id))}
            >
              {p.id === 'day' ? `📅 ${t(p.label)}` : t(p.label)}
            </button>
          ))}
        </div>
        {isDay && (
          <div className="day-bar">
            <button onClick={() => pickDay(dayStart(pickedDay, -1))} aria-label={t('Day before')}>
              ‹
            </button>
            <button className="day-name" onClick={() => setShowCalendar(true)}>
              📅 {formatDayYear(pickedDay)}
            </button>
            <button onClick={() => pickDay(dayStart(pickedDay, 1))} disabled={isToday} aria-label={t('Day after')}>
              ›
            </button>
          </div>
        )}
      </header>

      <div className="report">
        {isOwner &&
          !restaurant &&
          asks.map((a) => (
            <div className="card ask-card" key={a.id}>
              <h3 className="card-title">🙋 {t('{name} asks to cancel a sale', { name: staffName(a.asker ?? t('Cashier')) })}</h3>
              <div className="history-row">
                <span>
                  <strong>{a.items}</strong>
                  <small>
                    {formatTime(a.created_at)} · {paidWith(a)} · {a.customer_name ?? t('Walk-in')}
                  </small>
                  {a.cancel_note && <span className="ask-words">“{a.cancel_note}”</span>}
                </span>
                <strong>{formatMoney(a.total)}</strong>
              </div>
              <div className="row-buttons">
                <button className="secondary-button" onClick={() => void refuseToCancel(a.id).then(() => showMessage(t('The sale stays.')))}>
                  {t('No, keep it')}
                </button>
                <button className="danger-button" onClick={() => setOpenSale(a.id)}>
                  {t('Open sale')}
                </button>
              </div>
            </div>
          ))}
        <div className={withCosts ? 'report-buttons' : undefined}>
          <button className="primary-button summary-open" onClick={() => setShowSummary(true)}>
            📄{' '}
            {isDay && !isToday
              ? t('Summary for {day}', { day: `${pickedDay.getDate()} ${monthShort(pickedDay)}` })
              : t("Today's summary")}
          </button>
          {withCosts && (
            <button className="secondary-button add-cost" onClick={() => setAddingCost(true)}>
              ＋ {t('Add a cost')}
            </button>
          )}
        </div>

        {/* Colours have one job each: near-black totals, green profit,
            amber for credit (money not in yet), red when going down. */}
        <div className="kpis">
          <div className="kpi">
            <small>{t('Sales')}</small>
            <FitMoney amount={summary.sales} />
            {change !== null && (
              <em className={change >= 0 ? 'c-pos' : 'c-neg'}>
                {change === 0
                  ? t('Same as {before}', { before: t(period.before) })
                  : `${change > 0 ? '▲' : '▼'} ${t(change > 0 ? '{money} more than {before}' : '{money} less than {before}', { money: formatMoney(Math.abs(change)), before: t(period.before) })}`}
              </em>
            )}
          </div>
          {/* A meat shop's profit has its own card below: one day alone doesn't show it. */}
          {isOwner && !meat && (
            <div className="kpi profit">
              <small>{t('Profit')}</small>
              <FitMoney amount={shownProfit} className={shownProfit < 0 ? 'c-neg' : ''} />
              <em className={shownProfit < 0 ? 'c-neg' : 'c-pos'}>{shownProfit < 0 ? t('You lost money') : t('Money you made')}</em>
            </div>
          )}
          {withCosts ? (
            <button className="kpi kpi-button" onClick={() => setShowCosts(true)}>
              <small>{t('Costs')}</small>
              <FitMoney amount={costs.spent} className="c-neg" />
              <em>{t('{n} written down', { n: costs.lines.length })} ›</em>
            </button>
          ) : null}
          {(!withCosts || meat) && (
            <div className="kpi">
              <small>{t('Money in')}</small>
              <FitMoney amount={moneyIn} />
              <em>{t('Cash and phone money')}</em>
            </div>
          )}
          <div className="kpi credit">
            <small>{t('Sold on credit')}</small>
            <FitMoney amount={summary.credit_given} />
            <em className="c-amb">{t('Written in the credit book')}</em>
          </div>
        </div>
        {/* A restaurant's profit comes from its costs, not from dish costs. */}
        {isOwner && !restaurant && !meat && profit.unknown_qty > 0 && (
          <p className="sheet-note">
            {noCostText(profit.unknown_qty)}
          </p>
        )}

        {meat && isOwner && (
          <MeatProfitCard start={start} end={end} day={isDay ? pickedDay : periodId === 'today' ? dayStart(new Date()) : null} onSeeCosts={() => setShowCosts(true)} />
        )}

        {/* Restaurant: profit after daily and monthly costs. */}
        {restaurant && <RestaurantReport start={start} end={end} onSeeCosts={() => setShowCosts(true)} />}

        <div className="card">
          <h3 className="card-title">{t('Money in by method')}</h3>
          {methodsForReport(money.filter((row) => row.amount).map((row) => row.paid_by)).map((m) => {
            const amount = money.find((row) => row.paid_by === m.id)?.amount ?? 0;
            const share = moneyIn > 0 ? Math.round((amount / moneyIn) * 100) : 0;
            return (
              <div className="method-row" key={m.id}>
                <span>{tWord(m.label)}</span>
                <div className="bar">
                  <div className="bar-fill" style={{ width: `${Math.max(0, share)}%`, background: m.color }} />
                </div>
                <strong>{formatMoney(amount)}</strong>
              </div>
            );
          })}
        </div>

        {isOwner && (
          <div className="card">
            <h3 className="card-title">{restaurant ? t('Money each waiter took') : t('Sales by staff')}</h3>
            {byStaff.length === 0 && <p className="sheet-note">{t('No sales yet.')}</p>}
            {byStaff.map((s) => (
              <div className="method-row" key={s.staff_id ?? 'unknown'}>
                <span>
                  {s.name ? staffName(s.name) : t('Unknown')}
                  <small className="row-sub">
                    {tn(s.count, '{n} sale', '{n} sales')}
                  </small>
                </span>
                <div className="bar">
                  <div className="bar-fill top" style={{ width: `${Math.max(0, (s.amount / staffMax) * 100)}%` }} />
                </div>
                <strong>{formatMoney(s.amount)}</strong>
              </div>
            ))}
          </div>
        )}

        {isOwner && backs.length > 0 && (
          <div className="card">
            <h3 className="card-title split">
              <span>{t('Cancelled and returned')}</span>
              <span className="c-neg">{formatMoney(backTotal)}</span>
            </h3>
            {RETURN_REASONS.map((r) => ({ ...r, ...backBy((b) => b.reason, r.id) }))
              .filter((r) => r.count > 0)
              .map((r) => (
                <p className="hint" key={r.id}>
                  {r.icon} {t(r.short)}: {r.count} · {formatMoney(r.amount)}
                </p>
              ))}
            <h3 className="card-title">{t('Who made those sales')}</h3>
            {backStaff.map((s) => (
              <div className="history-row" key={s.id}>
                <span className="grow">
                  {s.name ? staffName(s.name) : t('Unknown')}
                  <small>{tn(s.count, '1 time', '{n} times')}</small>
                  <span className="bar-track">
                    <i style={{ width: `${backTotal > 0 ? (s.amount / backTotal) * 100 : 0}%` }} />
                  </span>
                </span>
                <strong>{formatMoney(s.amount)}</strong>
              </div>
            ))}
          </div>
        )}

        <div className="card">
          <h3 className="card-title">{meat ? t('What was sold') : t('Top sellers')}</h3>
          {top.length === 0 && <p className="sheet-note">{t('No sales yet.')}</p>}
          {top.map((seller) => (
            <div className="method-row" key={seller.product_id}>
              <span>
                <InlinePic product={seller} /> {foodName(seller.name)}
              </span>
              <div className="bar">
                <div className="bar-fill top" style={{ width: `${(seller.amount / topMax) * 100}%` }} />
              </div>
              {meat ? (
                <strong className="qty-money">
                  {qtyNice(seller.qty, seller.unit)}
                  <small>{formatMoney(Math.round(seller.amount))}</small>
                </strong>
              ) : (
                <strong>{t('{qty} sold', { qty: qtyNice(seller.qty, seller.unit) })}</strong>
              )}
            </div>
          ))}
        </div>

        <div className="card">
          <h3 className="card-title">{isDay ? t('Sales that day') : t('Recent sales')}</h3>
          {recent.length === 0 && <p className="sheet-note">{t('No sales yet.')}</p>}
          {!restaurant && recent.length > 0 && <p className="hint">{isOwner ? t('Tap a sale to see it, or to cancel it.') : t('Tap a sale to see it.')}</p>}
          {restaurant && receiptsOn && recent.length > 0 && <p className="hint">{t('Tap 🧾 on a sale to send or print its receipt.')}</p>}
          {recent.map((r) => {
            // What the sale comes to now, and what is owed on it now: without
            // the items taken back. (Wholly cancelled: crossed out, nothing owed.)
            const partBack = !r.cancelled && r.back > 0;
            const total = partBack ? r.total - r.back : r.total;
            const owed = r.cancelled ? 0 : Math.max(0, r.owed - r.off_book);
            return (
            <div
              className={`history-row${restaurant ? '' : ' sale-row'}${r.cancelled || r.returns_sale_id ? ' gone' : ''}`}
              key={r.id}
              onClick={restaurant ? undefined : () => setOpenSale(r.returns_sale_id ?? r.id)}
            >
              <span>
                <strong>{r.customer_name ?? t('Walk-in')}</strong>
                <small>
                  {formatTime(r.created_at)} · {paidWith(r)}
                  {/* On credit: how much came in then, and how much is owed. */}
                  {owed > 0 && owed < total && (
                    <span className="c-amb part-paid">
                      {t('paid {paid} · you demand {rest}', { paid: formatMoney(total - owed), rest: formatMoney(owed) })}
                    </span>
                  )}
                  {owed > 0 && owed >= total ? ` · ${t('on credit')}` : ''}
                  {r.items && <SaleItems items={r.items} />}
                  {r.staff_name && <span className="by-staff">{t('by {name}', { name: staffName(r.staff_name) })}</span>}
                </small>
                {r.returns_sale_id && <span className="sale-pill">{t('Taken back · sold {day}', { day: r.sold_at ? formatDay(parseDbTime(r.sold_at)) : '' })}</span>}
                {r.cancelled === 1 && (
                  <span className="sale-pill">
                    {t('Cancelled')} {formatTime(r.back_at)} · {t(RETURN_REASONS.find((x) => x.id === r.back_reason)?.short ?? 'Wrong sale')}
                  </span>
                )}
                {partBack && (
                  <span className="sale-pill amber">
                    {r.back_reasons === 1 ? reasonShort(r.back_reason) : t('Brought back')}: {r.back_items} ·{' '}
                    <span className="nowrap">−{formatMoney(r.back)}</span>
                  </span>
                )}
                {r.asked === 1 && <span className="sale-pill amber">🙋 {t('Asked to cancel')}</span>}
              </span>
              <strong className={owed > 0 ? 'c-amb' : ''}>
                {partBack && <s>{formatMoney(r.total)}</s>}
                {formatMoney(total)}
              </strong>
              {!restaurant && (
                <button
                  className="sale-open"
                  aria-label={t('Open sale')}
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenSale(r.returns_sale_id ?? r.id);
                  }}
                >
                  ›
                </button>
              )}
              {restaurant && receiptsOn && (
                <button className="receipt-mini" aria-label={t('Receipt')} onClick={() => setReceiptOf(r.id)}>
                  🧾
                </button>
              )}
            </div>
            );
          })}
        </div>
      </div>
      {showSummary && (
        <DaySummarySheet day={isDay ? pickedDay : dayStart(new Date())} restaurant={restaurant} onClose={() => setShowSummary(false)} />
      )}
      {openSale && (
        <SaleSheet
          saleId={openSale}
          receiptsOn={receiptsOn}
          onReceipt={setReceiptOf}
          onSellAgain={onSellAgain}
          onMessage={showMessage}
          onClose={() => setOpenSale(null)}
        />
      )}
      {receiptOf && <ReceiptSheet saleId={receiptOf} start="preview" onClose={() => setReceiptOf(null)} />}
      {addingCost && <CostSheet startDay={isDay ? pickedDay : undefined} onClose={() => setAddingCost(false)} onSaved={showMessage} />}
      {toastBox}
      {showCalendar && <CalendarSheet value={pickedDay} onPick={pickDay} onClose={() => setShowCalendar(false)} />}
    </div>
  );
}
