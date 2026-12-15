import { useState } from 'react';
import type { Product } from '../db/schema';

// One line in the cart: which product, and how many.
export type CartLine = { product: Product; qty: number };

// A "hook" is a reusable piece of React state plus the functions that change it.
// The cart lives only in memory: it is cleared when the sale is finished.
export function useCart() {
  const [lines, setLines] = useState<CartLine[]>([]);

  function add(product: Product) {
    setLines((current) => {
      const existing = current.find((line) => line.product.id === product.id);
      if (existing) {
        // Already in the cart: add one more.
        return current.map((line) =>
          line.product.id === product.id ? { ...line, qty: line.qty + 1 } : line,
        );
      }
      // New product: add a line with quantity 1.
      return [...current, { product, qty: 1 }];
    });
  }

  function removeOne(productId: string) {
    setLines((current) =>
      current
        .map((line) => (line.product.id === productId ? { ...line, qty: line.qty - 1 } : line))
        .filter((line) => line.qty > 0), // Drop lines that reached 0.
    );
  }

  function clear() {
    setLines([]);
  }

  const itemCount = lines.reduce((sum, line) => sum + line.qty, 0);
  const total = lines.reduce((sum, line) => sum + line.qty * (line.product.price ?? 0), 0);

  // How many of this product are in the cart (used for the badge on each card).
  function qtyOf(productId: string) {
    return lines.find((line) => line.product.id === productId)?.qty ?? 0;
  }

  return { lines, add, removeOne, clear, itemCount, total, qtyOf };
}
