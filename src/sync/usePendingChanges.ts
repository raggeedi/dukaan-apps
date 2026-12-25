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

// The ids of a table's rows with changes that have not reached the online shop yet.
export function useWaitingRows(table: string): Set<string> {
  const [ids, setIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    let live = true;
    const look = () =>
      db
        .getAll<{ id: string }>("SELECT DISTINCT json_extract(data, '$.id') AS id FROM ps_crud WHERE json_extract(data, '$.type') = ?", [table])
        .then((rows) => live && setIds(new Set(rows.map((r) => r.id))))
        .catch(() => {});
    look();
    const timer = setInterval(look, 3000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [table]);
  return ids;
}
