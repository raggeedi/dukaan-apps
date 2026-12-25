import { useEffect, useRef } from 'react';
import { onScan } from './scanGuard';

// The cash box in Checkout is typed on its own big keys. On a computer people
// type on the keyboard, and nothing happened. This sends those keys there.
// When a box is being typed in, that box gets the keys itself.
const MAX_GAP_MS = 60; // keys closer together than this may be a barcode scanner

export function useCashKeys(press: (key: string) => void, value: string, restore: (value: string) => void, enabled: boolean) {
  const now = useRef({ press, value, restore });
  now.current = { press, value, restore };

  useEffect(() => {
    if (!enabled) return;
    let last = 0;
    let before = ''; // the cash before a barcode was scanned

    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key === 'Backspace' ? '⌫' : e.key;
      if (!/^[\d.,⌫]$/.test(key)) return;
      e.preventDefault();
      if (e.timeStamp - last > MAX_GAP_MS) before = now.current.value;
      last = e.timeStamp;
      // Leave the button tapped last: Enter would press that one again.
      if (target?.tagName === 'BUTTON') target.blur();
      now.current.press(key);
    }
    window.addEventListener('keydown', onKey);
    const stop = onScan(() => now.current.restore(before)); // a barcode is not cash
    return () => {
      window.removeEventListener('keydown', onKey);
      stop();
    };
  }, [enabled]);
}
