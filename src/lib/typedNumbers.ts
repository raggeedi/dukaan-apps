// Number keyboards are not the same on every phone. Some have a comma where
// others have a dot, and an Arabic keyboard types ٥ for 5. The browser throws
// away what it doesn't know in a number box: "6,50" became 650, "2,5" kg became
// 25, and Arabic digits did nothing. Here they are typed as the app reads them.

// "٥٠٠" and "۵۰۰" → "500".
export const latinDigits = (text: string) =>
  text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',');

const isNumberBox = (el: EventTarget | null): el is HTMLInputElement =>
  el instanceof HTMLInputElement && (el.type === 'number' || ['numeric', 'decimal', 'tel'].includes(el.inputMode));

export function startTypedNumbers() {
  // The box where a comma was typed as a dot, what was before it, and the
  // digits after it: a third digit means it was a thousands comma ("1,250").
  let comma: { box: HTMLInputElement; before: string; after: string } | null = null;

  document.addEventListener(
    'beforeinput',
    (e) => {
      const box = e.target;
      const last = comma;
      comma = null;
      if (!isNumberBox(box) || !e.data || !e.cancelable || e.isComposing) return;
      const typed = latinDigits(e.data);
      // A name typed in the phone box was saved as the phone, and WhatsApp got it.
      if (box.inputMode === 'tel' && /\p{L}/u.test(typed)) return e.preventDefault();

      // (A dot is right on every phone, also one set to French.)
      if (box.type === 'number' && box.inputMode === 'decimal' && typed === ',') {
        e.preventDefault();
        const before = box.value;
        if (before.includes('.')) return; // one dot is enough
        document.execCommand('insertText', false, '.');
        comma = { box, before, after: '' };
        return;
      }
      if (last?.box === box && /^\d$/.test(typed) && box.value === (last.after ? `${last.before}.${last.after}` : last.before)) {
        const after = last.after + typed;
        if (after.length === 3) {
          e.preventDefault();
          // React hears of it only when the value is set past its own setter.
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, last.before + after);
          box.dispatchEvent(new Event('input', { bubbles: true }));
          return;
        }
        if (typed !== e.data) {
          e.preventDefault();
          document.execCommand('insertText', false, typed);
        }
        comma = { box, before: last.before, after };
        return;
      }
      if (typed !== e.data) {
        e.preventDefault();
        document.execCommand('insertText', false, typed);
      }
    },
    { capture: true },
  );
}
