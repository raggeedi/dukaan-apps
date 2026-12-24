// On a computer, turning the mouse wheel over a number box that is being typed
// in changes the number: a price of 500 became 499 just by scrolling the form.
// So the box lets go first, and the wheel only scrolls.
export function startNumberWheelGuard() {
  window.addEventListener(
    'wheel',
    (e) => {
      const box = document.activeElement;
      if (box instanceof HTMLInputElement && box.type === 'number' && e.target === box) box.blur();
    },
    { capture: true, passive: true },
  );
}
