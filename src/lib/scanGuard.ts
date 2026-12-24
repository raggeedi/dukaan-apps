// A USB barcode scanner "types" the code and presses Enter wherever the cursor
// is. In a price box that made the barcode the price, and Enter saved it. So a
// scan in a box that is not for barcodes is taken out again, and its Enter
// presses nothing. The product form listens for the code (onScan).
//
// Boxes for barcodes: search boxes, and boxes marked data-scan.
const MAX_GAP_MS = 60; // a scanner types a number every few milliseconds, a person can't
const CODE = /^\d{8,}$/;
const EVENT = 'dukaan-scan';

export function startScanGuard() {
  let typed = '';
  let last = 0;
  let box: HTMLInputElement | HTMLTextAreaElement | null = null;
  let before = ''; // what the box said before the scan

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement ? e.target : null;
      const now = performance.now();
      if (now - last > MAX_GAP_MS || target !== box) {
        typed = '';
        box = target;
        before = target?.value ?? '';
      }
      last = now;
      if (e.key !== 'Enter') {
        if (e.key.length === 1) typed += e.key;
        return;
      }
      const code = typed;
      typed = '';
      if (!CODE.test(code) || (target && (target.type === 'search' || 'scan' in target.dataset))) return;
      e.preventDefault();
      if (target) {
        e.stopPropagation();
        setValue(target, before);
      }
      window.dispatchEvent(new CustomEvent(EVENT, { detail: code }));
    },
    true, // before the box itself hears the Enter
  );
}

// Changes a box the way typing does, so React sees it.
function setValue(box: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const kind = box instanceof HTMLInputElement ? HTMLInputElement : HTMLTextAreaElement;
  Object.getOwnPropertyDescriptor(kind.prototype, 'value')!.set!.call(box, value);
  box.dispatchEvent(new Event('input', { bubbles: true }));
}

// Calls `gotCode` for each such scan. Returns how to stop.
export function onScan(gotCode: (code: string) => void) {
  const listen = (e: Event) => gotCode((e as CustomEvent<string>).detail);
  window.addEventListener(EVENT, listen);
  return () => window.removeEventListener(EVENT, listen);
}
