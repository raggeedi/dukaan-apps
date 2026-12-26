import { useState } from 'react';
import { createPortal } from 'react-dom';
import { t, type Text } from '../i18n/i18n';
import { formatMoney, fromMinor, moneyInputMode, moneyNumber, toMinor, typedMoney } from '../lib/money';
import { PayMethodPicker } from '../components/PayMethodPicker';
import { useBusy } from '../lib/useBusy';
import { reportError } from '../lib/errorReports';
import { dayStart, monthYear, parseDbTime } from '../lib/dates';
import { shownEmoji } from '../lib/emoji';
import { saveCost, useCostTypes } from './costActions';
import { findType, monthStart, offeredTypes, typeNamed, type CostType } from './costTypes';
import { sellsWithoutStock } from '../meat/noStock';

// The name of a type in the phone's language: ready-made ones are saved in
// English and translated, the owner's own are shown as typed.
export const typeName = (ty: CostType | undefined) => (!ty ? t('Other') : ty.builtin ? t(ty.name as Text) : ty.name);

// "4 × 12,000": how much at what price, written by an older version of the app.
export function qtyText(qty: number | null, unitPrice: number | null) {
  if (!qty) return '';
  const amount = `${Number(qty.toFixed(2))}`;
  return unitPrice ? `${amount} × ${moneyNumber(unitPrice)}` : amount;
}

// The day as 'YYYY-MM-DD' (phone time), for <input type="date">.
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromDayKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

// The months a monthly cost can be for: this month and the 11 before it.
const MONTHS_BACK = 11;
// (and the month it opened on, when that is longer ago).
const monthChoices = (opened: Date) => {
  const list = Array.from({ length: MONTHS_BACK + 1 }, (_, i) => monthStart(new Date(), -i));
  return list.some((m) => m.getTime() === opened.getTime()) ? list : [...list, opened];
};

export type EditCost = {
  id: string;
  type: string;
  amount: number;
  paid_by: string | null;
  note: string | null;
  created_at: string;
};

// "Add a cost" (or change one). The same form for both kinds:
//   daily or monthly → what for (or "＋ Other" to type a name) → how much →
//   paid from (cash or mobile money) → a note → the day (or the month).
// `startMonthly`: opens on Monthly ("Add a monthly cost").
// `startDay`: the day it starts on (a day picked on the Report), else today.
// `startMonth`: the month it starts on (the month shown on the Monthly tab).
type CostSheetProps = {
  cost?: EditCost;
  startMonthly?: boolean;
  startDay?: Date;
  startMonth?: Date;
  onClose: () => void;
  onSaved?: (text: string) => void;
};
export function CostSheet({ cost, startMonthly = false, startDay, startMonth, onClose, onSaved }: CostSheetProps) {
  const { types: every, loaded, change } = useCostTypes();
  const meatShop = sellsWithoutStock();
  const saved = offeredTypes(every, meatShop);
  const old = findType(every, cost?.type);
  const types = !old || saved.includes(old) ? saved : [...saved, old]; // its name is missing from the list: still a chip here
  const [monthly, setMonthly] = useState(old ? old.monthly : startMonthly);
  const [typeId, setTypeId] = useState(cost?.type ?? '');
  const [otherName, setOtherName] = useState<string | null>(null); // typing a name with "＋ Other"
  const [amount, setAmount] = useState(fromMinor(cost?.amount));
  const [paidBy, setPaidBy] = useState(cost?.paid_by ?? 'cash');
  const [note, setNote] = useState(cost?.note ?? '');
  const when = cost ? parseDbTime(cost.created_at) : null;
  const [day, setDay] = useState(() => dayKey(when ?? startDay ?? new Date()));
  const [month, setMonth] = useState(() => monthStart(when ?? startMonth ?? new Date()).getTime());
  const [months] = useState(() => monthChoices(monthStart(when ?? startMonth ?? new Date())));
  const [problem, setProblem] = useState('');
  const saving = useBusy(); // a double tap must not write the cost twice

  // The chips of this kind. The type of the cost being changed stays even if hidden.
  const shown = types.filter((ty) => ty.monthly === monthly && (!ty.hidden || ty.id === cost?.type));
  const ty = types.find((x) => x.id === typeId);
  const typing = otherName !== null;
  const picked = typing ? otherName.trim() !== '' : !!ty && ty.monthly === monthly;

  function pickKind(next: boolean) {
    if (next === monthly) return;
    setMonthly(next);
    setTypeId('');
    setOtherName(null);
  }

  function pickType(next: CostType) {
    setOtherName(null);
    setTypeId(next.id);
    // The usual amount, unless something was typed already.
    if (!cost && amount === '' && next.price) setAmount(fromMinor(next.price));
  }

  // The day it is saved on. A monthly cost for this month: today. For an
  // earlier month: the 1st of it (or the day it had, when changed in the same month).
  function savedDay(): Date {
    if (!monthly) return fromDayKey(day);
    const chosen = new Date(month);
    if (when && monthStart(when).getTime() === month) return dayStart(when);
    return chosen.getTime() === monthStart(new Date()).getTime() ? dayStart(new Date()) : chosen;
  }

  const minor = toMinor(amount);
  const save = () =>
    saving.run(async () => {
      try {
        let type = ty;
        if (typing) {
          // The name typed is kept, so it is a chip next time.
          type = typeNamed(types, otherName, monthly, typeName);
          const keep = type;
          await change((now) => (now.some((x) => x.id === keep.id) ? now.map((x) => (x.id === keep.id ? keep : x)) : [...now, keep]));
        }
        await saveCost({ id: cost?.id, type: type!.id, amount: minor, paidBy, note, day: savedDay(), monthly });
        onSaved?.(t('{name} saved · {money}', { name: typeName(type), money: formatMoney(minor) }));
        onClose();
      } catch (e) {
        reportError(e, 'error', 'Save cost');
        setProblem(t('The cost was not saved. Try again.'));
      }
    });

  // The saved types first: a type tapped before they are read would be lost.
  if (!loaded) return null;
  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet form cost-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{cost ? t('Change cost') : t('Add a cost')}</h2>
          <button className="link-button" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>

        <div className="field-label">{t('Daily or monthly?')}</div>
        <div className="segmented">
          <button type="button" className={!monthly ? 'active' : ''} onClick={() => pickKind(false)}>
            ☀️ {t('Daily')}
          </button>
          <button type="button" className={monthly ? 'active' : ''} onClick={() => pickKind(true)}>
            📅 {t('Monthly')}
          </button>
        </div>

        {monthly && (
          <label>
            {t('Month')}
            <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {months.map((m) => (
                <option key={m.getTime()} value={m.getTime()}>
                  {monthYear(m)}
                </option>
              ))}
            </select>
          </label>
        )}

        <div className="field-label">{t('What for?')}</div>
        <div className="cost-chips">
          {shown.map((x) => (
            <button key={x.id} type="button" className={!typing && x.id === typeId ? 'chip active' : 'chip'} onClick={() => pickType(x)}>
              {shownEmoji(x.emoji)} {typeName(x)}
            </button>
          ))}
          <button type="button" className={typing ? 'chip active add' : 'chip add'} onClick={() => setOtherName(otherName ?? '')}>
            ＋ {t('Other')}
          </button>
        </div>
        {typing ? (
          <label>
            {t('Name')}
            <input
              value={otherName}
              maxLength={40}
              autoFocus
              placeholder={monthly ? t('e.g. Guard, Internet') : t('e.g. Camel meat, Boda delivery')}
              onChange={(e) => setOtherName(e.target.value)}
            />
            <small className="sheet-note">{t('It is kept, so you can pick it next time.')}</small>
          </label>
        ) : null}

        <label>
          {t('How much?')}
          <input
            className="big-input"
            inputMode={moneyInputMode()}
            value={amount}
            onChange={(e) => setAmount(typedMoney(e.target.value))}
          />
        </label>

        <div className="field-label">{t('Paid from')}</div>
        <PayMethodPicker value={paidBy} onPick={setPaidBy} />

        <label>
          {t('Note (you can leave it)')}
          <input value={note} maxLength={400} placeholder={monthly ? '' : t(meatShop ? 'e.g. 2 goats from Ali' : 'e.g. 10 kg rice, onions')} onChange={(e) => setNote(e.target.value)} />
        </label>

        {!monthly && (
          <label>
            {t('Day')}
            <input type="date" value={day} max={dayKey(new Date())} onChange={(e) => e.target.value && setDay(e.target.value > dayKey(new Date()) ? dayKey(new Date()) : e.target.value)} />
          </label>
        )}
        {monthly && <p className="sheet-note">{t('Shared over the days of the month in profit.')}</p>}
        {problem && <p className="form-warning">{problem}</p>}

        <button className="primary-button" disabled={!picked || !(minor > 0) || saving.busy} onClick={save}>
          {!picked ? t('Pick what it is for') : minor > 0 ? `${t('Save')} · ${formatMoney(minor)}` : t('Save')}
        </button>
      </div>
    </div>,
    document.body,
  );
}

// The day a cost was written on, at midnight (for grouping by day).
export const costDay = (createdAt: string) => dayStart(parseDbTime(createdAt));
