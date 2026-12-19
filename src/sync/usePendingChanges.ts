import { useEffect, useState } from 'react';
import { db } from '../db/database';

// How many changes made on this phone have not reached the online shop yet.
// Looked at every few seconds (PowerSync keeps them in its own upload queue).
export function usePendingChanges(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let live = true;
    const look = () =>
      db
        .getUploadQueueStats()
        .then((stats) => live && setCount(stats.count))
        .catch(() => {});
    look();
    const timer = setInterval(look, 3000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, []);
  return count;
}
