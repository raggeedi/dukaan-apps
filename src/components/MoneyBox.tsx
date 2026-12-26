import { useLayoutEffect, useRef, useState } from 'react';
import { decimalsOf, moneyInputMode, typedMoney } from '../lib/money';
import { MoneySign } from './MoneySign';

type Props = {
  label: string;
  code: string; // which money is typed
  value: string; // as typed, without commas: "10000" or "12.50"
  onChange: (value: string) => void;
  autoFocus?: boolean;
};

// 10000 is hard to tell from 100000, so shillings are shown as 10,000 while
// they are typed. (Dollars stay as typed: there "6,50" means 6.50.)
const grouped = (text: string, code: string) => (decimalsOf(code) || !/^\d+$/.test(text) ? text : Number(text).toLocaleString('en-US'));

// A big box for an amount of money at Checkout. It opens the phone's own number
// keyboard; ✓ (Done) on it closes it again.
export function MoneyBox({ label, code, value, onChange, autoFocus }: Props) {
  const box = useRef<HTMLInputElement>(null);
  // A comma that appears or goes moves the cursor to the end. So it is put back
  // after the same number of digits as before: a digit in the middle can be fixed.
  const [digitsBefore, setDigitsBefore] = useState<number | null>(null);
  const shown = grouped(value, code);
  const typed = useRef(false); // something was typed since the box was tapped
  useLayoutEffect(() => {
    const el = box.current;
    if (digitsBefore === null || !el || document.activeElement !== el) return;
    let at = 0;
    for (let seen = 0; at < shown.length && seen < digitsBefore; at++) if (shown[at] !== ',') seen++;
    el.setSelectionRange(at, at);
    setDigitsBefore(null);
  }, [shown, digitsBefore]);

  // The change appearing at the top can push this box under Confirm: bring it back.
  useLayoutEffect(() => {
    if (value !== '' && document.activeElement === box.current) box.current?.closest('label')?.scrollIntoView({ block: 'nearest' });
  }, [value]);

  return (
    <label className="cash-display">
      <small>{label}</small>
      <span>
        <MoneySign code={code} size={24} />
        <input
          ref={box}
          inputMode={moneyInputMode(code)}
          enterKeyHint="done"
          autoComplete="off"
          placeholder="0"
          value={shown}
          onChange={(e) => {
            typed.current = true;
            const next = typedMoney(e.target.value, code).replace(/^0+(?=\d)/, '');
            if (!decimalsOf(code)) {
              const after = e.target.value.slice(e.target.selectionStart ?? e.target.value.length).replace(/,/g, '').length;
              setDigitsBefore(Math.max(0, next.length - after));
            }
            onChange(next);
          }}
          // An amount is there already (Exact was tapped): typing replaces it,
          // 8500 after 10,000 is not 100,008,500. (A moment later: the tap itself
          // puts the cursor somewhere. A second tap does that again, to fix one digit.)
          onFocus={(e) => {
            const el = e.currentTarget;
            typed.current = false;
            setTimeout(() => document.activeElement === el && !typed.current && el.select());
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          autoFocus={autoFocus}
        />
      </span>
    </label>
  );
}
