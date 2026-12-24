import { useEffect, useRef } from 'react';

// The phone's Back button (and the swipe from the edge).
//
// The app is one page, so Back used to leave it, also in the middle of a
// checkout or a product form. Now it closes what is open on top of the screen,
// one at a time; with nothing open it goes to Sell; and from there it leaves.
//
// How: the first tap adds an extra step to the page's history. Back takes that
// step away, we are told (popstate), and the next tap adds it again. It must be
// added during a tap: Chrome skips steps a page adds by itself.
const isStep = () => (history.state as { step?: boolean } | null)?.step === true;

// The ‹ of a page inside a tab: a restaurant's order, its Waiting to pay list,
// or the costs.
const pageBack = () => document.querySelector<HTMLElement>('.back-button');
export const insidePage = () => pageBack() !== null;

// Closes the panel, form or scanner on top, the same way as a tap beside it,
// or else the page inside the tab. False when nothing is open.
function closeTop() {
  const open = [...document.querySelectorAll<HTMLElement>('.sheet-backdrop, .scanner')].at(-1) ?? pageBack();
  if (!open) return false;
  (open.matches('.scanner') ? open.querySelector<HTMLElement>('.scanner-top button') : open)?.click();
  return true;
}

// goHome: what Back does when nothing is open.
export function useBackButton(goHome: () => void) {
  const home = useRef(goHome);
  home.current = goHome;
  useEffect(() => {
    let hash = location.hash;
    let closing = false; // closeTop taps too: that is not the person's tap
    const onTap = () => {
      if (!closing && !isStep()) history.pushState({ step: true }, '');
    };
    const onPop = () => {
      const moved = location.hash !== hash; // to or from the admin page
      hash = location.hash;
      if (moved || isStep()) return;
      closing = true;
      if (closeTop()) {
        // Another Back straight after, without a tap in between, closes the
        // next one, or goes to Sell. (Chrome may skip this step.)
        history.pushState({ step: true }, '');
      } else home.current();
      closing = false;
    };
    const onHash = () => (hash = location.hash);
    window.addEventListener('click', onTap, true);
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', onHash);
    return () => {
      window.removeEventListener('click', onTap, true);
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('hashchange', onHash);
    };
  }, []);
}
