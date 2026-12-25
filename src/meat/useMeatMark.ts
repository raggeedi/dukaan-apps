import { useEffect } from 'react';
import { useQuery, useStatus } from '@powersync/react';
import { isOnlineShop, shopId } from '../db/database';
import type { Shop } from '../db/schema';
import { hasMeatMarks, savedSells, saveSells, shouldMarkMeat } from '../lib/meat';
import { readJson } from '../lib/shopMoney';
import { useSession } from '../session/SessionContext';
import { setMeatShop } from './meatActions';

// Saves "this is a meat shop" with the shop as soon as that is possible: the
// answer at sign-up waits on the phone until the new shop has come down from
// online. Also puts it back for a shop that sells only meat but lost it. Only
// the owner's phone may change the shop.
export function useMeatMark(shop: Shop | undefined) {
  const { isOwner } = useSession();
  const { hasSynced } = useStatus();
  const { data, isLoading } = useQuery<{ name: string; category: string | null; unit: string | null }>('SELECT name, category, unit FROM products WHERE archived_at IS NULL');
  const ready = isOwner && !isLoading && !!shop && (!isOnlineShop() || (!!hasSynced && shop.id === shopId())) && shop.business_type !== 'restaurant';
  const categories = readJson<string[]>(shop?.categories, []);
  const mark = ready && shouldMarkMeat(categories, data);
  // The shop knows it now. An old answer left here would undo a change made on
  // another phone later.
  const marked = hasMeatMarks(categories);
  useEffect(() => {
    if (marked && savedSells() === 'meat') saveSells(null);
  }, [marked]);
  useEffect(() => {
    if (mark) void setMeatShop(true).catch((error) => console.error('The meat shop could not be saved:', error));
  }, [mark]);
}
