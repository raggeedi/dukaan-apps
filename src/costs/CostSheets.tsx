import { shownEmoji } from '../lib/emoji';
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { t, type Text } from '../i18n/i18n';
import { formatMoney, fromMinor, moneyInputMode, moneyNumber, toMinor } from '../lib/money';
import { PayMethodPicker } from '../components/PayMethodPicker';
import { useBusy } from '../lib/useBusy';
import { reportError } from '../lib/errorReports';
import { dayStart, parseDbTime } from '../lib/dates';
import { receiptPhoto, saveCost, useCostTypes } from './costActions';
import { COST_UNITS, newTypeId, type CostType, type CostUnit } from './costTypes';

// The name of a type in the phone's language: ready-made ones are saved in
// English and translated, the owner's own are shown as typed.
export const typeName = (ty: CostType | undefined) => (!ty ? t('Other') : ty.builtin ? t(ty.name as Text) : ty.name);

const UNIT_WORD: Record<Exclude<CostUnit, ''>, Text> = { kg: 'kg', sack: 'sack', litre: 'litre', piece: 'piece' };
export const unitWord = (unit: CostUnit) => (unit ? t(UNIT_WORD[unit]) : '');

// "4 kg × 12,000" (or "3 × 6,500" with no unit).
export function qtyText(qty: number | null, unitPrice: number | null, unit: CostUnit = '') {
  if (!qty) return '';
  const amount = `${Number(qty.toFixed(2))}${unit ? ` ${unitWord(unit)}` : ''}`;
  return unitPrice ? `${amount} × ${moneyNumber(unitPrice)}` : amount;
}

// The day as 'YYYY-MM-DD' (phone time), for <input type="date">.
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fromDayKey = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export type EditCost = {
  id: string;
  type: string;
  amount: number;
  qty: number | null;
  unit_price: number | null;
  paid_to: string | null;
  paid_by: string | null;
  note: string | null;
  photo: string | null;
  paid_at: string | null;
  created_at: string;
};

// "Add a cost" (or change one): the type, how much at what price, who was
// paid, which day, paid from where (or owed), a note and a receipt photo.
// `startType`: the type already picked ("Pay now" on a monthly cost).
// `startDay`: the day it starts on (a day picked on the Report), else today.
type CostSheetProps = {
  cost?: EditCost;
  startType?: CostType;
  startDay?: Date;
  onClose: () => void;
  onSaved?: (text: string) => void;
};
export function CostSheet({ cost, startType, startDay, onClose, onSaved }: CostSheetProps) {
  const { types, loaded } = useCostTypes();
  const shown = types.filter((ty) => !ty.hidden || ty.id === cost?.type);
  const [typeId, setTypeId] = useState(cost?.type ?? startType?.id ?? '');
  const [qty, setQty] = useState(cost?.qty ? String(cost.qty) : '');
  const [price, setPrice] = useState(cost?.unit_price ? fromMinor(cost.unit_price) : '');
  const [amount, setAmount] = useState(fromMinor(cost ? cost.amount : startType?.price));
  const [paidTo, setPaidTo] = useState(cost?.paid_to ?? startType?.seller ?? '');
  const [paidBy, setPaidBy] = useState(cost?.paid_by ?? 'cash');
  const [note, setNote] = useState(cost?.note ?? '');
  const [photo, setPhoto] = useState<string | null>(cost?.photo ?? null);
  const [day, setDay] = useState(() => dayKey(cost ? parseDbTime(cost.created_at) : (startDay ?? new Date())));
  const [newType, setNewType] = useState(false);
  const [problem, setProblem] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const saving = useBusy(); // a double tap must not write the cost twice
  const ty = types.find((x) => x.id === typeId);

  // How much × price each = the amount (the amount can still be typed over).
  const counted = ty?.unit || qty !== '';
  const timesPrice = Number(qty) > 0 && toMinor(price) > 0 ? fromMinor(Math.round(Number(qty) * toMinor(price))) : '';
  function changeQty(nextQty: string, nextPrice: string) {
    setQty(nextQty);
    setPrice(nextPrice);
    const q = Number(nextQty);
    if (q > 0 && toMinor(nextPrice) > 0) setAmount(fromMinor(Math.round(q * toMinor(nextPrice))));
  }

  function pickType(next: CostType) {
    setTypeId(next.id);
    if (cost) return; // changing a cost keeps what was typed
    // What the type picked before filled in is replaced (Rent's 900,000 and
    // landlord must not stay on Charcoal); what the owner typed is kept.
    const filledPrice = ty?.price ? fromMinor(ty.price) : '';
    const nextPrice = fromMinor(next.price);
    const filledAmount = amount === '' || amount === filledPrice || amount === timesPrice;
    if (paidTo === '' || paidTo === ty?.seller) setPaidTo(next.seller);
    if (next.unit && !next.monthly) {
      if (filledAmount) setAmount('');
      changeQty(qty, price === '' || price === filledPrice ? nextPrice : price);
    } else {
      setQty('');
      setPrice('');
      if (filledAmount) setAmount(nextPrice);
    }
  }

  async function gotPhoto(file: File | undefined) {
    if (!file) return;
    try {
      setPhoto(await receiptPhoto(file));
    } catch {
      setProblem(t('That photo could not be opened. Try another.'));
    }
  }

  const minor = toMinor(amount);
  const save = () =>
    saving.run(async () => {
      try {
        await saveCost({
          id: cost?.id,
          type: typeId,
          amount: minor,
          qty: Number(qty) > 0 ? Number(qty) : null,
          // Another amount typed over it (a lower price agreed): "4 kg × 12,000" would no longer be true.
          unitPrice: timesPrice !== '' && toMinor(timesPrice) === minor ? toMinor(price) : null,
          paidTo,
          paidBy,
          note,
          photo,
          day: fromDayKey(day),
        });
        onSaved?.(t('{name} saved · {money}', { name: typeName(ty), money: formatMoney(minor) }));
        onClose();
      } catch (e) {
        reportError(e, 'error', 'Save cost');
        setProblem(t('The cost was not saved. Try again.'));
      }
    });

  // The saved types first: a type tapped before they are read would fill in nothing.
  if (!loaded) return null;
  return createPortal(
    <>
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet form cost-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{cost ? t('Change cost') : t('Add a cost')}</h2>
          <button className="link-button" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>

        <div className="field-label">{t('Type of cost')}</div>
        <div className="cost-kinds">
          {shown.map((x) => (
            <button key={x.id} type="button" className={`${x.id === typeId ? 'active' : ''}${x.builtin ? '' : ' own'}`} onClick={() => pickType(x)}>
              <span>{shownEmoji(x.emoji)}</span>
              {typeName(x)}
            </button>
          ))}
          <button type="button" className="new-kind" onClick={() => setNewType(true)}>
            <span>＋</span>
            {t('New type')}
          </button>
        </div>

        {counted && (
          <div className="form-row">
            <label>
              {t('How much')}
              <span className="input-with-unit">
                <input inputMode="decimal" value={qty} onChange={(e) => changeQty(e.target.value.replace(/[^\d.]/g, ''), price)} />
                {ty?.unit && <em>{unitWord(ty.unit)}</em>}
              </span>
            </label>
            <label>
              {t('Price each')}
              <input inputMode={moneyInputMode()} value={price} onChange={(e) => changeQty(qty, e.target.value.replace(/[^\d.]/g, ''))} />
            </label>
          </div>
        )}
        <label>
          {t('Amount')}
          <input
            className="big-input"
            inputMode={moneyInputMode()}
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))}
          />
        </label>
        {counted && timesPrice !== '' && toMinor(timesPrice) === minor && (
          <p className="hint">= {qtyText(Number(qty), toMinor(price), ty?.unit)}</p>
        )}

        <div className="form-row">
          <label>
            {t('Paid to')}
            <input value={paidTo} maxLength={150} placeholder={t('e.g. Xaliimo, meat stall')} onChange={(e) => setPaidTo(e.target.value)} />
          </label>
          <label>
            {t('Day')}
            <input type="date" value={day} max={dayKey(new Date())} onChange={(e) => e.target.value && setDay(e.target.value > dayKey(new Date()) ? dayKey(new Date()) : e.target.value)} />
          </label>
        </div>

        <div className="field-label">{t('Paid from')}</div>
        <PayMethodPicker value={paidBy} onPick={setPaidBy} />
        <button type="button" className={`pay-method owed${paidBy === 'owed' ? ' active' : ''}`} onClick={() => setPaidBy('owed')}>
          <span>📒</span>
          {t('Not paid yet: we owe them')}
        </button>

        <label>
          {t('Note (you can leave it)')}
          <input value={note} maxLength={400} onChange={(e) => setNote(e.target.value)} />
        </label>

        <input ref={fileInput} type="file" accept="image/*" capture="environment" hidden onChange={(e) => gotPhoto(e.target.files?.[0])} />
        {photo ? (
          <div className="receipt-photo">
            <img src={photo} alt={t('Receipt photo')} />
            <button type="button" className="link-button danger" onClick={() => setPhoto(null)}>
              {t('Remove photo')}
            </button>
          </div>
        ) : (
          <button type="button" className="link-button photo-button" onClick={() => fileInput.current?.click()}>
            📷 {t('Add a photo of the receipt')}
          </button>
        )}
        {problem && <p className="form-warning">{problem}</p>}

        <button className="primary-button" disabled={!typeId || !(minor > 0) || saving.busy} onClick={save}>
          {!typeId ? t('Pick the type of cost') : minor > 0 ? `${t('Save')} · ${formatMoney(minor)}` : t('Save')}
        </button>
      </div>
    </div>
      {newType && (
        <CostTypeSheet
          onClose={() => setNewType(false)}
          onSaved={(saved) => {
            setNewType(false);
            pickType(saved);
          }}
        />
      )}
    </>,
    document.body,
  );
}

const TYPE_EMOJIS = '🐪🥩🐐🐔🐟🍚🌾🧅🍅🥔🥕🥛🍞☕🧂🛢️⛽🔥🛵🚚💧💡🧽🧼🔧🪑🍽️👥🏠📱🧾📦';
const split = (s: string) => [...new Intl.Segmenter().segment(s)].map((x) => x.segment);

// A new type of cost (or change one): name, picture, how often, what it is
// counted in, usual price and seller, and whether it is part of food cost.
export function CostTypeSheet({
  type,
  startMonthly = false,
  onClose,
  onSaved,
}: {
  type?: CostType;
  startMonthly?: boolean; // "Add a monthly cost" starts on Every month
  onClose: () => void;
  onSaved?: (saved: CostType) => void;
}) {
  const { types, change } = useCostTypes();
  const [name, setName] = useState(type && !type.builtin ? type.name : '');
  const [emoji, setEmoji] = useState(type?.emoji ?? (startMonthly ? '🧾' : '📦'));
  const [monthly, setMonthly] = useState(type?.monthly ?? startMonthly);
  const [unit, setUnit] = useState<CostUnit>(type?.unit ?? '');
  const [price, setPrice] = useState(type?.price ? fromMinor(type.price) : '');
  const [seller, setSeller] = useState(type?.seller ?? '');
  const [food, setFood] = useState(type?.food ?? false);
  const [hidden, setHidden] = useState(type?.hidden ?? false);
  const saving = useBusy();
  const builtin = type?.builtin ?? false;
  const nameTaken = !builtin && types.some((x) => x.id !== type?.id && typeName(x).toLowerCase() === name.trim().toLowerCase());

  const submit = () =>
    saving.run(async () => {
      const next: CostType = {
        id: type?.id ?? newTypeId(),
        name: builtin ? type!.name : name.trim(),
        emoji,
        monthly,
        unit: monthly ? '' : unit,
        price: toMinor(price) > 0 ? toMinor(price) : null,
        seller: seller.trim(),
        food: monthly ? false : food,
        hidden,
        builtin,
      };
      await change((now) => (type ? now.map((x) => (x.id === type.id ? next : x)) : [...now, next]));
      onSaved?.(next);
      onClose();
    });

  return createPortal(
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet form" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{type ? typeName(type) : t('New type of cost')}</h2>
          <button className="link-button" onClick={onClose}>
            {t('Cancel')}
          </button>
        </div>
        {!builtin && (
          <label>
            {t('Name')}
            <input value={name} maxLength={40} placeholder={t('e.g. Camel meat, Boda delivery')} onChange={(e) => setName(e.target.value)} autoFocus={!type} />
          </label>
        )}
        {nameTaken && <p className="form-warning">{t('There is already a type with this name.')}</p>}

        <div className="field-label">{t('Picture')}</div>
        <div className="emoji-pick">
          {split(TYPE_EMOJIS).map((e) => (
            <button key={e} type="button" className={e === emoji ? 'active' : ''} onClick={() => setEmoji(e)}>
              {e}
            </button>
          ))}
        </div>

        <div className="field-label">{t('How often?')}</div>
        <div className="cost-often">
          <button type="button" className={!monthly ? 'active' : ''} onClick={() => setMonthly(false)}>
            <strong>{t('Now and then')}</strong>
            <small>{t('market, charcoal, fuel')}</small>
          </button>
          <button type="button" className={monthly ? 'active' : ''} onClick={() => setMonthly(true)}>
            <strong>{t('Every month')}</strong>
            <small>{t('rent, staff pay, power')}</small>
          </button>
        </div>

        {!monthly && (
          <>
            <div className="field-label">{t('Counted in')}</div>
            <div className="chiprow">
              {COST_UNITS.map((u) => (
                <button key={u || 'none'} type="button" className={u === unit ? 'chip active' : 'chip'} onClick={() => setUnit(u)}>
                  {u ? unitWord(u) : t('Nothing')}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="form-row">
          <label>
            {monthly ? t('Amount each month') : unit ? t('Usual price of 1 {unit}', { unit: unitWord(unit) }) : t('Usual price')}
            <input inputMode={moneyInputMode()} value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ''))} />
          </label>
          <label>
            {monthly ? t('Paid to') : t('Usual seller')}
            <input value={seller} maxLength={60} onChange={(e) => setSeller(e.target.value)} />
          </label>
        </div>
        {monthly && <p className="hint">{t('Each day carries 1/30 of it, so the day you pay does not look like a loss.')}</p>}

        {!monthly && (
          <div className="receipt-toggle">
            <span>
              <strong>🍽️ {t('Part of the food cost')}</strong>
              <small>{t('Already in the dish costs on the Menu, so it is not taken off profit twice. It shows in the Food check.')}</small>
            </span>
            <button className={`switch${food ? ' on' : ''}`} role="switch" aria-checked={food} aria-label={t('Part of the food cost')} onClick={() => setFood(!food)} />
          </div>
        )}
        {type && (
          <div className="receipt-toggle">
            <span>
              <strong>{t('Hide this type')}</strong>
              <small>{t('It no longer shows in Add a cost. Old costs keep it.')}</small>
            </span>
            <button className={`switch${hidden ? ' on' : ''}`} role="switch" aria-checked={hidden} aria-label={t('Hide this type')} onClick={() => setHidden(!hidden)} />
          </div>
        )}

        <button className="primary-button" disabled={(!builtin && (!name.trim() || nameTaken)) || saving.busy} onClick={submit}>
          {t('Save type')}
        </button>
      </div>
    </div>,
    document.body,
  );
}

// The day a cost was written on, at midnight (for grouping by day).
export const costDay = (createdAt: string) => dayStart(parseDbTime(createdAt));
