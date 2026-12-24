// The id of the row that corrects a product's stock after counting the shelf:
// the product's own id, with a 9 where a normal id has a 4 (so it is never
// another row's), and the number of this count at the end. Two phones that
// have seen the same counts make the same id for the next one.
export function countId(productId: string, before: string[]): string {
  const start = parseInt(productId.slice(-4), 16);
  const make = (n: number) => `${productId.slice(0, 14)}9${productId.slice(15, -4)}${((start + n) % 0x10000).toString(16).padStart(4, '0')}`;
  const used = new Set(before);
  let n = 1;
  while (used.has(make(n))) n++;
  return make(n);
}
