import { useEffect, useRef } from 'react';

// A USB or Bluetooth barcode scanner on a computer (or a tablet) acts like a
// keyboard: it "types" the code very fast and presses Enter. This listens
// for that anywhere on the screen, so the cashier can scan without first
// tapping the search box. Typing by hand is much slower, so it is ignored.
// When a box is being typed in, that box handles the keys itself.
const MAX_GAP_MS = 60; // a scanner types a letter every few milliseconds
const MIN_LENGTH = 4;

export function useScannerKeys(onCode: (code: string) => void, enabled = true) {
  const buffer = useRef('');
  const last = useRef(0);
  const handler = useRef(onCode);
  handler.current = onCode;

  useEffect(() => {
    if (!enabled) return;
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const now = performance.now();
      if (now - last.current > MAX_GAP_MS) buffer.current = '';
      last.current = now;
      if (e.key === 'Enter') {
        const code = buffer.current;
        buffer.current = '';
        if (code.length >= MIN_LENGTH) {
          e.preventDefault();
          handler.current(code);
        }
        return;
      }
      if (e.key.length === 1) buffer.current += e.key;
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
