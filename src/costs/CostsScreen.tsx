import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@powersync/react';
import { t, tWord } from '../i18n/i18n';
import { formatMoney, moneyNumber } from '../lib/money';
import { clock, dayStart, formatDay, monthYear, parseDbTime, periodStart, sameDay, thisDay, toDbTime } from '../lib/dates';
import { methodInfo } from '../lib/payments';
import { staffName } from '../lib/staffName';
import { useBusy } from '../lib/useBusy';
import { shownEmoji } from '../lib/emoji';
import { PayMethodPicker } from '../components/PayMethodPicker';
import { payOwedCost, removeCost, useCostTypes } from './costActions';
import { daysInMonth, findType, monthStart, typeIdOf } from './costTypes';
import { paidByMobile, paidInCash, sumOf, useCosts, withTypes, type CostLine, type CostRow } from './useCosts';
import { CostSheet, costDay, qtyText, typeName, type EditCost } from './CostSheets';

const PERIODS = [
  { id: 'today', label: 'Today', daysBack: 0 },
  { id: 'week', label: '7 days', daysBack: 6 },
  { id: 'month', label: '30 days', daysBack: 29 },
] as const;
const NO_END = '9999-12-31';

// How a cost was paid: "Cash", "MTN MoMo" ... or "Not paid yet" (an older version).
export const paidFromText = (paidBy: string | null) =>
  paidBy === 'owed' ? t('Not paid yet: they demand it from us') : tWord(methodInfo(paidBy ?? 'cash')?.label ?? paidBy ?? '');

// Report → See all costs (owner only). Two tabs:
//   Daily: the costs of today (or 7 days, 30 days, a day picked on the
//          Report), with how much was cash and how much mobile money;
//   Monthly: the monthly costs of one month, and what that is a day.
type Props = { startOn: string; day: Date | null; onBack: () => void; onMessage: (text: string) => void };
export function CostsScreen({ startOn, day: pickedDay, onBack, onMessage }: Props) {
  const [monthlyTab, setMonthlyTab] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // The green header, with the tabs and the totals of the tab shown.
  const header = (lines: CostLine[], first: string, below?: React.ReactNode) => (
    <header className="sell-header page-header">
      <h1>
        <button className="back-button" onClick={onBack} aria-label={t('Back')}>‹</button>
        {t('Costs')}
      </h1>
      <div className="hero-seg two cost-tabs">
        <button className={!monthlyTab ? 'active' : ''} onClick={() => setMonthlyTab(false)}>
          {t('Daily')}
        </button>
        <button className={monthlyTab ? 'active' : ''} onClick={() => setMonthlyTab(true)}>
          {t('Monthly')}
        </button>
      </div>
      {below}
      <div className="cost-kpis">
        <div className="total">
          {first}
          <strong>{moneyNumber(sumOf(lines))}</strong>
        </div>
        <div>
          💵 {t('Cash')}
          <strong>{moneyNumber(sumOf(lines.filter(paidInCash)))}</strong>
        </div>
        <div>
          📱 {t('Mobile money')}
          <strong>{moneyNumber(sumOf(lines.filter(paidByMobile)))}</strong>
        </div>
      </div>
    </header>
  );
  return (
    <div className="screen costs-screen">
      {monthlyTab ? (
        <MonthlyTab header={header} onOpen={setOpenId} onMessage={onMessage} />
      ) : (
        <DailyTab header={header} startOn={startOn} pickedDay={pickedDay} onOpen={setOpenId} onMessage={onMessage} />
      )}
      {openId && <CostDetail id={openId} onClose={() => setOpenId(null)} onMessage={onMessage} />}
    </div>
  );
}

type TabProps = {
  header: (lines: CostLine[], first: string, below?: React.ReactNode) => React.ReactNode;
  onOpen: (id: string) => void;
  onMessage: (text: string) => void;
};

function DailyTab({ header, startOn, pickedDay, onOpen, onMessage }: TabProps & { startOn: string; pickedDay: Date | null }) {
  const [periodId, setPeriodId] = useState(startOn);
  const onDay = periodId === 'day' && pickedDay;
  const daysBack = PERIODS.find((p) => p.id === periodId)?.daysBack ?? 0;
  const today = thisDay();
  const { start, end } = useMemo(
    () => (onDay ? { start: toDbTime(dayStart(onDay)), end: toDbTime(dayStart(onDay, 1)) } : { start: periodStart(daysBack), end: NO_END }),
    [onDay, daysBack, today],
  );
  const c = useCosts(start, end);
  const [adding, setAdding] = useState(false);

  // Costs grouped by day, newest day first.
  const days: { day: Date; lines: CostLine[] }[] = [];
  for (const line of c.daily) {
    const day = costDay(line.created_at);
    const last = days[days.length - 1];
    if (last && sameDay(last.day, day)) last.lines.push(line);
    else days.push({ day, lines: [line] });
  }
  const dayTitle = (d: Date) => (sameDay(d, new Date()) ? t('Today') : formatDay(d));
  const periodWord = onDay ? formatDay(onDay) : t(PERIODS.find((p) => p.id === periodId)?.label ?? 'Today');

  return (
    <>
    {header(c.daily, periodWord)}
    <div className="report">
      <div className="chiprow cost-periods">
        {PERIODS.map((p) => (
          <button key={p.id} className={p.id === periodId ? 'chip active' : 'chip'} onClick={() => setPeriodId(p.id)}>
            {t(p.label)}
          </button>
        ))}
        {pickedDay && (
          <button className={periodId === 'day' ? 'chip active' : 'chip'} onClick={() => setPeriodId('day')}>
            {formatDay(pickedDay)}
          </button>
        )}
      </div>
      <button className="add-cost-dashed" onClick={() => setAdding(true)}>
        ＋ {t('Add a daily cost')}
      </button>

      {days.length === 0 && <p className="sheet-note center">{t('Nothing written down yet.')}</p>}
      {days.map(({ day, lines }) => (
        <div key={day.toISOString()}>
          <div className="day-title">
            {dayTitle(day)}
            <span>{moneyNumber(sumOf(lines))}</span>
          </div>
          <div className="card">
            {lines.map((l) => (
              <CostRowButton key={l.id} line={l} when={clock(parseDbTime(l.created_at))} onOpen={onOpen} />
            ))}
          </div>
        </div>
      ))}
      {c.daily.length > 0 && <p className="sheet-note center">{t('Tap a cost to see it all, change it or remove it.')}</p>}
      {adding && <CostSheet startDay={onDay || undefined} onClose={() => setAdding(false)} onSaved={onMessage} />}
    </div>
    </>
  );
}

function MonthlyTab({ header, onOpen, onMessage }: TabProps) {
  const thisMonth = monthStart(new Date()).getTime();
  const [month, setMonth] = useState(thisMonth);
  const [adding, setAdding] = useState(false);
  const { types } = useCostTypes();
  const from = new Date(month);
  const { data } = useQuery<CostRow>(
    `SELECT e.id, e.type, e.note, e.amount, e.qty, e.unit_price, e.paid_to, e.paid_by, e.created_at,
            e.photo IS NOT NULL AS has_photo, st.name AS staff_name
     FROM expenses e LEFT JOIN staff st ON st.id = e.staff_id
     WHERE datetime(e.created_at) >= ? AND datetime(e.created_at) < ?
     ORDER BY julianday(e.created_at)`,
    [toDbTime(from), toDbTime(monthStart(from, 1))],
  );
  const lines = withTypes(data, types).filter((l) => l.monthly);
  const total = sumOf(lines);
  const days = daysInMonth(from);
  const go = (plus: number) => setMonth(monthStart(from, plus).getTime());

  const nav = (
    <div className="month-nav">
      <button onClick={() => go(-1)} aria-label={t('Back')}>‹</button>
      <span>{monthYear(from)}</span>
      <button disabled={month >= thisMonth} onClick={() => go(1)} aria-label={t('Next')}>›</button>
    </div>
  );
  return (
    <>
    {header(lines, t('Total'), nav)}
    <div className="report">
      <button className="add-cost-dashed" onClick={() => setAdding(true)}>
        ＋ {t('Add a monthly cost')}
      </button>
      <div className="card">
        {lines.length === 0 && <p className="sheet-note">{t('No monthly costs written down for this month. Add rent, staff pay, power ...')}</p>}
        {lines.map((l) => (
          <CostRowButton key={l.id} line={l} when={formatDay(parseDbTime(l.created_at))} onOpen={onOpen} />
        ))}
        {total > 0 && (
          <p className="per-day">
            {t('About {money} a day (÷ {n} days), taken off each day’s profit.', { money: moneyNumber(Math.round(total / days)), n: days })}
          </p>
        )}
      </div>
      {adding && <CostSheet startMonthly startMonth={from} onClose={() => setAdding(false)} onSaved={onMessage} />}
    </div>
    </>
  );
}

// One cost in a list: what for, when, paid from where, how much.
function CostRowButton({ line: l, when, onOpen }: { line: CostLine; when: string; onOpen: (id: string) => void }) {
  const via = l.paid_by === 'owed' ? 'owed' : paidInCash(l) ? 'cash' : '';
  return (
    <button className="cost-row" onClick={() => onOpen(l.id)}>
      <span className="cost-row-emoji">{shownEmoji(l.costType?.emoji ?? '📦')}</span>
      <span className="cost-row-text">
        <strong>{typeName(l.costType)}</strong>
        <small>
          {[when, l.note || l.paid_to, l.staff_name && t('by {name}', { name: staffName(l.staff_name) })].filter(Boolean).join(' · ')}{' '}
          <span className={`paid-via ${via}`}>{paidFromText(l.paid_by)}</span>
        </small>
      </span>
      <span className="cost-row-amount">
        <strong className={l.paid_by === 'owed' ? 'c-amb' : 'c-neg'}>−{moneyNumber(l.amount)}</strong>
      </span>
    </button>
  );
}

// One cost: everything about it, its receipt, and Change / Remove.
function CostDetail({ id, onClose, onMessage }: { id: string; onClose: () => void; onMessage: (text: string) => void }) {
  const { data } = useQuery<EditCost & { qty: number | null; unit_price: number | null; paid_to: string | null; photo: string | null; paid_at: string | null; staff_name: string | null }>(
    'SELECT e.*, st.name AS staff_name FROM expenses e LEFT JOIN staff st ON st.id = e.staff_id WHERE e.id = ?',
    [id],
  );
  const { types } = useCostTypes();
  const [changing, setChanging] = useState(false);
  const [payBy, setPayBy] = useState('cash');
  const busy = useBusy();
  const cost = data[0];
  if (!cost) return null;
  const ty = findType(types, typeIdOf(cost.type, cost.note));
  const when = parseDbTime(cost.created_at);

  function remove() {
    if (!window.confirm(t('Remove this cost?'))) return;
    busy.run(async () => {
      await removeCost(id);
      onMessage(t('Cost removed.'));
      onClose();
    });
  }

  const payNow = () =>
    busy.run(async () => {
      await payOwedCost(id, payBy);
      onMessage(t('{name} saved · {money}', { name: typeName(ty), money: formatMoney(cost.amount) }));
    });

  if (changing) return <CostSheet cost={{ ...cost, type: ty?.id ?? cost.type }} onClose={onClose} onSaved={onMessage} />;
  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>
            {shownEmoji(ty?.emoji ?? '📦')} {typeName(ty)}
          </h2>
          <button className="link-button" onClick={onClose}>
            {t('Close')}
          </button>
        </div>
        <div className="card cost-detail">
          {ty?.monthly && <Row label={t('Month')} value={monthYear(when)} />}
          <Row label={t('Amount')} value={<strong className="c-neg">{formatMoney(cost.amount)}</strong>} />
          {cost.qty ? <Row label={t('How much')} value={qtyText(cost.qty, cost.unit_price)} /> : null}
          {cost.paid_to && <Row label={t('Paid to')} value={cost.paid_to} />}
          <Row label={t('Day')} value={`${formatDay(when)} · ${clock(when)}`} />
          <Row label={t('Paid from')} value={[paidFromText(cost.paid_by), cost.paid_at && t('Paid {day}', { day: formatDay(parseDbTime(cost.paid_at)) })].filter(Boolean).join(' · ')} />
          {cost.note && <Row label={t('Note')} value={cost.note} />}
          {cost.staff_name && <Row label={t('Written by')} value={staffName(cost.staff_name)} />}
        </div>
        {cost.paid_by === 'owed' && (
          <>
            <h3>{t('Pay now')}</h3>
            <PayMethodPicker value={payBy} onPick={setPayBy} />
            <button className="primary-button" disabled={busy.busy} onClick={payNow}>
              {t('Save payment')} · {formatMoney(cost.amount)}
            </button>
          </>
        )}
        {cost.photo && (
          <>
            <h3>📎 {t('Receipt photo')}</h3>
            <img className="receipt-big" src={cost.photo} alt={t('Receipt photo')} />
          </>
        )}
        <div className="row-buttons">
          <button className="primary-button" onClick={() => setChanging(true)}>
            ✏️ {t('Change')}
          </button>
          <button className="secondary-button danger-text" disabled={busy.busy} onClick={remove}>
            {t('Remove')}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="history-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
