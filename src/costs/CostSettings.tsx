import { shownEmoji } from '../lib/emoji';
import { useState } from 'react';
import { useQuery } from '@powersync/react';
import { t } from '../i18n/i18n';
import { formatMoney, moneyNumber } from '../lib/money';
import { formatDay, parseDbTime, toDbTime } from '../lib/dates';
import { useCostTypes } from './costActions';
import { DAYS_IN_MONTH, monthlyTotal, typeIdOf, type CostType } from './costTypes';
import { CostSheet, CostTypeSheet, typeName, unitWord } from './CostSheets';

// More → Cost types: the owner's own types and the ready-made ones.
// Change, hide or add types. Ready-made ones can be hidden, not deleted.
export function CostTypesPanel() {
  const { types } = useCostTypes();
  const [editing, setEditing] = useState<CostType | 'new' | null>(null);
  const own = types.filter((ty) => !ty.builtin);
  const readyMade = types.filter((ty) => ty.builtin);

  const row = (ty: CostType) => (
    <button className="cost-row" key={ty.id} onClick={() => setEditing(ty)}>
      <span className="cost-row-emoji">{shownEmoji(ty.emoji)}</span>
      <span className="cost-row-text">
        <strong>{typeName(ty)}</strong>
        <small>
          {[ty.price ? `${moneyNumber(ty.price)}${ty.monthly ? ` / ${t('month')}` : ty.unit ? ` / ${unitWord(ty.unit)}` : ''}` : '', ty.seller]
            .filter(Boolean)
            .join(' · ')}
        </small>
      </span>
      {ty.hidden ? (
        <span className="type-pill off">{t('hidden')}</span>
      ) : ty.monthly ? (
        <span className="type-pill month">{t('monthly')}</span>
      ) : ty.food ? (
        <span className="type-pill">{t('food')}</span>
      ) : null}
      <span className="shop-row-arrow">›</span>
    </button>
  );

  return (
    <div className="card settings-card cost-types">
      {own.length > 0 && (
        <>
          <h4>{t('Your types')}</h4>
          {own.map(row)}
        </>
      )}
      <h4>{t('Ready-made')}</h4>
      {readyMade.map(row)}
      <button className="secondary-button" onClick={() => setEditing('new')}>
        ＋ {t('New type of cost')}
      </button>
      {editing && <CostTypeSheet type={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

// More → Monthly costs: rent, staff pay, power ... set once. Each day of the
// report carries 1/30 of the total. "Pay now" opens Add a cost with it filled
// in, to check the amount and pick where the money comes from.
export function MonthlyCostsPanel() {
  const { types } = useCostTypes();
  const [editing, setEditing] = useState<CostType | 'new' | null>(null);
  const [paying, setPaying] = useState<CostType | null>(null);
  const monthly = types.filter((ty) => ty.monthly && !ty.hidden);
  const total = monthlyTotal(types);
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  // This month's payments, to show "Paid 1 Dec" or "Not paid yet".
  const { data: paid } = useQuery<{ type: string | null; note: string | null; paid_by: string | null; created_at: string }>(
    'SELECT type, note, paid_by, created_at FROM expenses WHERE datetime(created_at) >= ? ORDER BY julianday(created_at)',
    [toDbTime(monthStart)],
  );
  const thisMonth = (ty: CostType) => paid.filter((p) => typeIdOf(p.type, p.note) === ty.id);

  return (
    <div className="card settings-card cost-types">
      <p className="sheet-note">{t('Set once. Each day carries its share, so the day you pay rent does not look like a loss.')}</p>
      {monthly.map((ty) => {
        const mine = thisMonth(ty);
        const when = mine.find((p) => p.paid_by !== 'owed')?.created_at;
        return (
          <div className="cost-row" key={ty.id}>
            <span className="cost-row-emoji">{shownEmoji(ty.emoji)}</span>
            <button className="cost-row-text" onClick={() => setEditing(ty)}>
              <strong>{typeName(ty)}</strong>
              <small>{ty.price ? `${moneyNumber(ty.price)} / ${t('month')}` : t('Tap to set the amount')}</small>
            </button>
            {when ? (
              <span className="type-pill">✓ {t('Paid {day}', { day: formatDay(parseDbTime(when)) })}</span>
            ) : mine.length > 0 ? (
              <span className="type-pill off">{t('owed')}</span>
            ) : ty.price ? (
              <button className="type-pill pay" onClick={() => setPaying(ty)}>
                {t('Pay now')}
              </button>
            ) : null}
          </div>
        );
      })}
      <button className="secondary-button" onClick={() => setEditing('new')}>
        ＋ {t('Add a monthly cost')}
      </button>
      {total > 0 && (
        <div className="check-box ok">
          <strong>{t('{money} a month', { money: formatMoney(total) })}</strong>
          <small>{t('= {money} a day, taken off each day’s profit.', { money: formatMoney(Math.round(total / DAYS_IN_MONTH)) })}</small>
        </div>
      )}
      {paying && <CostSheet startType={paying} onClose={() => setPaying(null)} />}
      {editing && (
        <CostTypeSheet
          type={editing === 'new' ? undefined : editing}
          startMonthly
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

