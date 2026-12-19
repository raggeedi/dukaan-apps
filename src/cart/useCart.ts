import { useEffect, useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Product } from '../db/schema';
import { isMeasured, lineTotal, roundQty } from '../lib/units';

// One line in the cart: which product, and how many (kg for a kg product).
export type CartLine = { product: Product; qty: number };

// − and + in the cart: ¼ kg (or ¼ plate), ½ metre or yard, or one piece.
export const stepFor = (product: Product) => (product.unit === 'kg' ? 0.25 : isMeasured(product) ? 0.5 : 1);

// A "hook" is a reusable piece of React state plus the functions that change it.
// The cart lives only in memory: it is cleared when the sale is finished.
export function useCart() {
  const [lines, setLines] = useState<CartLine[]>([]);

  // The cart stays while other tabs are open, and meanwhile the owner may
  // change a price (or the shop's money, which changes every price) or delete
  // a product. Keep each line's product as it is in the database now, so the
  // sale is never saved with an old price.
  const ids = JSON.stringify(lines.map((line) => line.product.id));
  const { data: fresh } = useQuery<Product>('SELECT * FROM products WHERE id IN (SELECT value FROM json_each(?))', [ids]);
  useEffect(() => {
    setLines((current) => {
      let changed = false;
      const next = current.flatMap((line) => {
        const row = fresh.find((p) => p.id === line.product.id);
        if (!row) return [line]; // not read yet
        if (row.archived_at) {
          changed = true;
          return [];
        }
        if (sameProduct(row, line.product)) return [line];
        changed = true;
        return [{ ...line, product: { ...line.product, ...row } }];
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
          line.product.id === product.id ? { ...line, qty: roundQty(line.qty + qty) } : line,
        );
      }
      // New product: add a line.
      return [...current, { product, qty: roundQty(qty) }];
    });
  }

  // Sets the exact quantity of a line (typed weight). 0 removes the line.
  function setQty(product: Product, qty: number) {
    setLines((current) => {
      const q = roundQty(qty);
      if (q <= 0) return current.filter((line) => line.product.id !== product.id);
      if (!current.some((line) => line.product.id === product.id)) return [...current, { product, qty: q }];
      return current.map((line) => (line.product.id === product.id ? { ...line, qty: q } : line));
    });
  }

  function removeOne(productId: string) {
    setLines((current) =>
      current
        .map((line) =>
          line.product.id === productId ? { ...line, qty: roundQty(line.qty - stepFor(line.product)) } : line,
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

// The columns a cart line uses.
const sameProduct = (a: Product, b: Product) =>
  a.price === b.price && a.cost_price === b.cost_price && a.name === b.name && a.unit === b.unit &&
  a.emoji === b.emoji && a.photo === b.photo;
