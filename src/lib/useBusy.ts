import { useRef, useState } from 'react';

// One save at a time. A second tap while the first save is still running does
// nothing, so a quick double tap can't save a sale, a payment or a delivery
// twice. `busy` is true while it runs, to grey out the button.
// (A ref, not only state: two taps can arrive before React redraws.)
export function useBusy() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);

  async function run<T>(work: () => Promise<T> | T): Promise<T | undefined> {
    if (running.current) return undefined;
    running.current = true;
    setBusy(true);
    try {
      return await work();
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return { busy, run };
}
