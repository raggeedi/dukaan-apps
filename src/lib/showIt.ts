// What opens under a button low on the screen was behind the menu at the
// bottom, so nobody saw it (the worker's email box and its Save). Give this as
// the ref of what opens: when it can't be seen, the page scrolls to it once.
export function showIt(opened: HTMLElement | null) {
  if (!opened) return;
  const menu = document.querySelector('.bottom-nav')?.getBoundingClientRect().top ?? window.innerHeight;
  const { top, height } = opened.getBoundingClientRect();
  // A long list needs only its start to be seen.
  if (top >= 0 && top + Math.min(height, menu / 3) <= menu) return;
  opened.scrollIntoView({ block: height > menu / 2 ? 'start' : 'center' });
}
