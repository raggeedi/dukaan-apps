import { useEffect, useRef } from 'react';

// A phone's own keyboard covers the bottom half of the screen, and the page
// under it doesn't know: a panel at the bottom ends up behind the keyboard.
// Give the panel's backdrop this ref. While a box in it is typed in, it takes
// only the room above the keyboard, and the box typed in is scrolled into it.
export function useKeyboardRoom<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    const seen = window.visualViewport;
    if (!el || !seen) return;
    let open = false;
    function fit() {
      const box = document.activeElement;
      const typing = box instanceof HTMLInputElement && el!.contains(box);
      // (Zoomed in with two fingers, the seen part is small too: no keyboard.)
      const now = typing && seen!.scale < 1.05 && document.documentElement.clientHeight - seen!.height > 120;
      el!.classList.toggle('keyboard', now);
      // Little room (a phone held sideways): the box typed in matters more than Confirm.
      el!.classList.toggle('tight', now && seen!.height < 280);
      el!.style.top = now ? `${seen!.offsetTop}px` : '';
      el!.style.height = now ? `${seen!.height}px` : '';
      if (now && !open) (box.closest('.typed-part') ?? box).scrollIntoView({ block: 'start' });
      open = now;
    }
    seen.addEventListener('resize', fit);
    seen.addEventListener('scroll', fit);
    return () => {
      seen.removeEventListener('resize', fit);
      seen.removeEventListener('scroll', fit);
    };
  }, []);
  return ref;
}
