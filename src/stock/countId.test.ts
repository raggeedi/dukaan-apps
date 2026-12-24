import { describe, expect, it } from 'vitest';
import { countId } from './countId';

describe('countId', () => {
  const product = '8f14e45f-ceea-467f-9d2b-00000000fffe';
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

  it('two phones that saw the same counts make the same id', () => {
    const first = countId(product, []);
    expect(first).toMatch(uuid);
    expect(first).not.toBe(product);
    expect(countId(product, ['7c9e6679-7425-40de-944b-e07fc1f90ae7'])).toBe(first); // an old version's count
  });

  it('every next count gets a new id, also past the last number', () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(countId(product, ids));
    expect(new Set(ids).size).toBe(5);
    for (const id of ids) expect(id).toMatch(uuid);
  });
});
