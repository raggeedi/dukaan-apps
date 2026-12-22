import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@powersync/react';
import { t, tn, tWord } from '../i18n/i18n';
import { formatMoney, formatShort, moneyNumber } from '../lib/money';
import { clock, formatDay, parseDbTime, periodStart, sameDay } from '../lib/dates';
import { methodInfo } from '../lib/payments';
import { staffName } from '../lib/staffName';
import { useBusy } from '../lib/useBusy';
import { removeCost, useCostTypes } from './costActions';
import { typeIdOf } from './costTypes';
import { useCosts, type CostLine } from './useCosts';
import { CostSheet, costDay, qtyText, typeName, type EditCost } from './CostSheets';

const PERIODS = [
  { id: 'today', label: 'Today', daysBack: 0 },
  { id: 'week', label: '7 days', daysBack: 6 },
  { id: 'month', label: '30 days', daysBack: 29 },
] as const;
const NO_END = '9999-12-31';

// How a cost was paid: "Cash", "MTN MoMo" ... or "Not paid yet".
export const paidFromText = (paidBy: string | null) =>
  paidBy === 'owed' ? t('Not paid yet: we owe them') : tWord(methodInfo(paidBy ?? 'cash')?.label ?? paidBy ?? '');

// Report → See all costs (owner only): sales, costs and profit for today,
// 7 or 30 days, where the money went by type, the food check, and every cost.
export function CostsScreen({ onBack, onMessage }: { onBack: () => void; onMessage: (text: string) => void }) {
  const [periodId, setPeriodId] = useState<(typeof PERIODS)[number]['id']>('today');
  const period = PERIODS.find((p) => p.id === periodId)!;
  const start = useMemo(() => periodStart(period.daysBack), [period.daysBack]);
  const c = useCosts(start, NO_END);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const max = Math.max(1, ...c.byType.map((x) => x.amount));

  // Costs grouped by day, newest day first.
  const days: { day: Date; lines: CostLine[] }[] = [];
  for (const line of c.lines) {
    const day = costDay(line.created_at);
    const last = days[days.length - 1];
    if (last && sameDay(last.day, day)) last.lines.push(line);
    else days.push({ day, lines: [line] });
  }
  const dayTitle = (d: Date) => (sameDay(d, new Date()) ? t('Today') : formatDay(d));

  return (
    <div className="screen costs-screen">
      <header className="sell-header page-header">
        <h1>
          <button className="back-button" onClick={onBack} aria-label={t('Back')}>‹</button>
          {t('Costs')}
        </h1>
        <div className="hero-seg">
          {PERIODS.map((p) => (
            <button key={p.id} className={p.id === periodId ? 'active' : ''} onClick={() => setPeriodId(p.id)}>
              {t(p.label)}
            </button>
          ))}
        </div>
        <div className="today costs-today">
          <div>
            <small>{t('Sales')}</small>
            <strong>{formatShort(c.sales)}</strong>
          </div>
          <div className="warn">
            <small>{t('Costs')}</small>
            <strong>{formatShort(c.spent)}</strong>
          </div>
          <div>
            <small>{t('Profit')}</small>
            <strong>{formatShort(c.profit)}</strong>
          </div>
        </div>
      </header>

      <div className="report">
        <button className="primary-button" onClick={() => setAdding(true)}>
          ＋ {t('Add a cost')}
        </button>

        <div className="card">
          <h3 className="card-title">{t('Where the money went')}</h3>
          {c.byType.length === 0 && <p className="sheet-note">{t('Nothing written down yet.')}</p>}
          {c.byType.map(({ type, amount }) => (
            <div className="cost-bar" key={type.id}>
              <span className="cost-bar-emoji">{type.emoji}</span>
              <span className="cost-bar-name">
                {typeName(type)}
                <small>{c.spent > 0 ? Math.round((amount / c.spent) * 100) : 0}%</small>
              </span>
              <strong>{moneyNumber(amount)}</strong>
              <div className="bar">
                <div className="bar-fill cost" style={{ width: `${(amount / max) * 100}%` }} />
              </div>
            </div>
          ))}
          {c.share > 0 && (
            <p className="sheet-note">
              {t('Monthly costs, {days}: {money} (1/30 a day).', { days: tn(c.days, '{n} day', '{n} days'), money: formatMoney(c.share) })}
            </p>
          )}
        </div>

        <FoodCheck menu={c.food} bought={c.foodBought} />

        {days.map(({ day, lines }) => (
          <div key={day.toISOString()}>
            <div className="day-title">
              {dayTitle(day)}
              <span>{moneyNumber(lines.reduce((s, l) => s + l.amount, 0))}</span>
            </div>
            <div className="card">
              {lines.map((l) => (
                <button className="cost-row" key={l.id} onClick={() => setOpenId(l.id)}>
                  <span className="cost-row-emoji">{l.costType?.emoji ?? '📦'}</span>
                  <span className="cost-row-text">
                    <strong>
                      {typeName(l.costType)}
                      {l.qty ? ` · ${qtyText(l.qty, null, l.costType?.unit)}` : ''}
                    </strong>
                    <small>
                      {[l.paid_to || l.note, clock(parseDbTime(l.created_at)), l.staff_name && t('by {name}', { name: staffName(l.staff_name) })]
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </span>
                  <span className="cost-row-amount">
                    {l.has_photo ? '📎 ' : ''}
                    <strong className={l.paid_by === 'owed' ? 'c-amb' : 'c-neg'}>−{moneyNumber(l.amount)}</strong>
                    {l.paid_by === 'owed' && <small className="c-amb">{t('owed')}</small>}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ))}
        {c.lines.length > 0 && <p className="sheet-note center">{t('Tap a cost to see it all, change it or remove it.')}</p>}
      </div>

      {adding && <CostSheet onClose={() => setAdding(false)} onSaved={onMessage} />}
      {openId && <CostDetail id={openId} onClose={() => setOpenId(null)} onMessage={onMessage} />}
    </div>
  );
}

// The menu says what food should have cost; the market says what it really cost.
function FoodCheck({ menu, bought }: { menu: number; bought: number }) {
  const diff = bought - menu;
  const pct = menu > 0 ? Math.round((Math.abs(diff) / menu) * 100) : 0;
  return (
    <div className="card food-check">
      <h3 className="card-title">{t('Food check')}</h3>
      <div className="history-row">
        <span>{t('Your menu says food should cost')}</span>
        <strong>{moneyNumber(menu)}</strong>
      </div>
      <div className="history-row">
        <span>{t('You bought at the market')}</span>
        <strong>{moneyNumber(bought)}</strong>
      </div>
      {bought === 0 ? (
        <p className="sheet-note">{t('Write down market shopping as Market / food to compare it with the menu.')}</p>
      ) : menu > 0 && pct > 5 && diff > 0 ? (
        <div className="check-box warn">
          <strong>⚠️ {t('{money} more than the menu ({pct}%)', { money: moneyNumber(diff), pct })}</strong>
          <small>{t('Check for waste, free meals, or market prices that went up. Then fix the dish costs on the Menu tab.')}</small>
        </div>
      ) : menu > 0 && pct > 5 ? (
        <div className="check-box">
          <strong>{t('{money} less than the menu ({pct}%)', { money: moneyNumber(-diff), pct })}</strong>
          <small>{t('Food bought for later days counts here too. If it stays low, the dish costs on the Menu may be too high.')}</small>
        </div>
      ) : (
        <div className="check-box ok">
          <strong>✓ {t('Close to the menu')}</strong>
        </div>
      )}
    </div>
  );
}

// One cost: everything about it, its receipt, and Change / Remove.
function CostDetail({ id, onClose, onMessage }: { id: string; onClose: () => void; onMessage: (text: string) => void }) {
  const { data } = useQuery<EditCost & { staff_name: string | null; note: string | null }>(
    'SELECT e.*, st.name AS staff_name FROM expenses e LEFT JOIN staff st ON st.id = e.staff_id WHERE e.id = ?',
    [id],
  );
  const { types } = useCostTypes();
  const [changing, setChanging] = useState(false);
  const busy = useBusy();
  const cost = data[0];
  if (!cost) return null;
  const ty = types.find((x) => x.id === typeIdOf(cost.type, cost.note));
  const when = parseDbTime(cost.created_at);

  function remove() {
    if (!window.confirm(t('Remove this cost?'))) return;
    busy.run(async () => {
      await removeCost(id);
      onMessage(t('Cost removed.'));
      onClose();
    });
  }

  if (changing) return <CostSheet cost={{ ...cost, type: ty?.id ?? cost.type }} onClose={onClose} onSaved={onMessage} />;
  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>
            {ty?.emoji ?? '📦'} {typeName(ty)}
          </h2>
          <button className="link-button" onClick={onClose}>
            {t('Close')}
          </button>
        </div>
        <div className="card cost-detail">
          <Row label={t('Amount')} value={<strong className="c-neg">{formatMoney(cost.amount)}</strong>} />
          {cost.qty ? <Row label={t('How much')} value={qtyText(cost.qty, cost.unit_price, ty?.unit)} /> : null}
          {cost.paid_to && <Row label={t('Paid to')} value={cost.paid_to} />}
          <Row label={t('Day')} value={`${formatDay(when)} · ${clock(when)}`} />
          <Row label={t('Paid from')} value={paidFromText(cost.paid_by)} />
          {cost.note && <Row label={t('Note')} value={cost.note} />}
          {cost.staff_name && <Row label={t('Written by')} value={staffName(cost.staff_name)} />}
        </div>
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
