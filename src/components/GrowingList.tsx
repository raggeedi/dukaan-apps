import { useCallback, useState, type ReactNode } from 'react';

const STEP = 60;

// A long list, drawn a part at a time: the first rows at once, and more as the
// end comes near while scrolling. A shop with 2,000 products waited seconds on
// a slow phone, every time Sell opened, for tiles nobody scrolls to.
export function GrowingList<T>({ items, children, after }: { items: T[]; children: (item: T) => ReactNode; after?: ReactNode }) {
  const [count, setCount] = useState(STEP);
  const more = items.length > count;
  const endRef = useCallback((end: HTMLElement | null) => {
    if (!end) return;
    const watch = new IntersectionObserver(
      (seen) => {
        if (seen.some((s) => s.isIntersecting)) setCount((n) => n + STEP);
      },
      { rootMargin: '1500px 0px' }, // well before it is on the screen
    );
    watch.observe(end);
    return () => watch.disconnect();
  }, []);
  return (
    <>
      {items.slice(0, count).map(children)}
      {/* A new one each time (key), so it is looked at again when it is still near. */}
      {more ? <span key={count} ref={endRef} className="list-end" aria-hidden /> : after}
    </>
  );
}
