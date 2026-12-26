import { useEffect, useState } from 'react';
import { useQuery } from '@powersync/react';
import { db } from '../db/database';
import type { Product } from '../db/schema';
import { CART_KEY, SAVING_KEY, keepCart } from './keptCart';
import { isMeasured, lineTotal, exactQty } from '../lib/units';

// One line in the cart: which product, and how many (kg for a kg product).
export type CartLine = { product: Product; qty: number };

// − and + in the cart: ¼ kg (or ¼ plate, ¼ litre), ½ metre or yard, or one piece.
export const stepFor = (product: Product) => (product.unit === 'kg' || product.unit === 'litre' ? 0.25 : isMeasured(product) ? 0.5 : 1);

// A "hook" is a reusable piece of React state plus the functions that change it.
// The cart is cleared when the sale is finished.
export function useCart() {
  const [lines, setLines] = useState<CartLine[]>(savedCart);

  // Kept for this browser tab too: the app reloads by itself when a new
  // version is installed, and that must not empty a sale being rung up.
  // (And on the phone, for when it closes the app: see keptCart.ts.)
  useEffect(() => {
    try {
      if (lines.length) sessionStorage.setItem(CART_KEY, JSON.stringify(lines));
      else {
        sessionStorage.removeItem(CART_KEY);
        sessionStorage.removeItem(SAVING_KEY);
      }
    } catch {
      // full (big photos) or not allowed: the cart just isn't kept
    }
    keepCart();
  }, [lines]);

  // The app closed or reloaded right after Confirm: the sale was saved, but
  // the cart was still kept. Empty it, so it can't be sold a second time.
  useEffect(() => {
    const saleId = sessionStorage.getItem(SAVING_KEY);
    if (!saleId) return;
    db.getOptional('SELECT id FROM sales WHERE id = ?', [saleId])
      .then((saved) => {
        if (saved && sessionStorage.getItem(SAVING_KEY) === saleId) setLines([]);
        if (sessionStorage.getItem(SAVING_KEY) === saleId) sessionStorage.removeItem(SAVING_KEY);
      })
      .catch(() => {});
  }, []);

  // The cart stays while other tabs are open, and meanwhile the owner may
  // change a price (or the shop's money, which changes every price) or delete
  // a product. Keep each line's product as it is in the database now, so the
  // sale is never saved with an old price.
  const ids = JSON.stringify(lines.map((line) => line.product.id));
  // One row per product asked for (`asked`), with its columns empty when it
  // is gone, so "gone" can be told apart from "not read yet".
  const { data: fresh } = useQuery<Product & { asked: string }>(
    'SELECT w.value AS asked, p.* FROM json_each(?) w LEFT JOIN products p ON p.id = w.value',
    [ids],
  );
  useEffect(() => {
    setLines((current) => {
      let changed = false;
      const next = current.flatMap((line) => {
        const answer = fresh.find((row) => row.asked === line.product.id);
        if (!answer) return [line]; // not read yet
        const { asked: _asked, ...row } = answer;
        if (!row.id || row.archived_at) {
          // Deleted, or not in this shop (a cart kept from before a log out).
          changed = true;
          return [];
        }
        if (sameProduct(row, line.product)) return [line];
        changed = true;
        const product = { ...line.product, ...row };
        // Changed from kg / yards to pieces: 2.5 in the cart becomes 3 pieces.
        const qty = isMeasured(product) ? line.qty : Math.max(1, Math.round(line.qty));
        return [{ ...line, product, qty }];
      });
      return changed ? next : current;
    });
  }, [fresh]);

  // Adds one piece, or `qty` kg for a kg product (picked on the How much panel).
  function add(product: Product, qty = stepFor(product)) {
    setLines((current) => {
      const existing = current.find((line) => line.product.id === product.id);
      if (existing) {
        // Already in the cart: add to it.
        return current.map((line) =>
          line.product.id === product.id ? { ...line, qty: exactQty(line.qty + qty) } : line,
        );
      }
      // New product: add a line.
      return [...current, { product, qty: exactQty(qty) }];
    });
  }

  // Sets the exact quantity of a line (typed weight). 0 removes the line.
  function setQty(product: Product, qty: number) {
    setLines((current) => {
      const q = exactQty(qty);
      if (q <= 0) return current.filter((line) => line.product.id !== product.id);
      if (!current.some((line) => line.product.id === product.id)) return [...current, { product, qty: q }];
      return current.map((line) => (line.product.id === product.id ? { ...line, qty: q } : line));
    });
  }

  function removeOne(productId: string) {
    setLines((current) =>
      current
        .map((line) =>
          line.product.id === productId ? { ...line, qty: exactQty(line.qty - stepFor(line.product)) } : line,
        )
        .filter((line) => line.qty > 0), // Drop lines that reached 0.
    );
  }

  function clear() {
    setLines([]);
  }

  // Pieces count one by one; a kg line counts as one item (½ kg of rice = 1 item).
  const itemCount = lines.reduce((sum, line) => sum + (isMeasured(line.product) ? 1 : line.qty), 0);
  // Each line is rounded to whole money, then added up (the receipt adds up too).
  const total = lines.reduce((sum, line) => sum + lineTotal(line.qty, line.product.price ?? 0), 0);

  // How many of this product are in the cart (used for the badge on each card).
  function qtyOf(productId: string) {
    return lines.find((line) => line.product.id === productId)?.qty ?? 0;
  }

  return { lines, add, setQty, removeOne, clear, itemCount, total, qtyOf };
}

export type Cart = ReturnType<typeof useCart>;

// The id of the sale this cart is being saved as, remembered until the cart is empty.
export async function newSaleId(): Promise<string> {
  const { id } = await db.get<{ id: string }>('SELECT uuid() AS id');
  try {
    sessionStorage.setItem(SAVING_KEY, id);
  } catch {
    // not allowed: then the cart isn't kept either
  }
  keepCart();
  return id;
}

function savedCart(): CartLine[] {
  try {
    const lines = JSON.parse(sessionStorage.getItem(CART_KEY) ?? '[]') as CartLine[];
    return Array.isArray(lines) ? lines.filter((l) => l?.product?.id && l.qty > 0) : [];
  } catch {
    return [];
  }
}

// The columns a cart line uses.
const sameProduct = (a: Product, b: Product) =>
  a.price === b.price && a.cost_price === b.cost_price && a.name === b.name && a.unit === b.unit &&
  a.emoji === b.emoji && a.photo === b.photo;
