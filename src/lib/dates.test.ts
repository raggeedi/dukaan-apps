import { expect, test } from 'vitest';
import { createdSince } from './dates';

test('createdSince keeps every row of the period, in both ways a time is saved', () => {
  const limit = createdSince('2026-03-01 21:00:00', 's.created_at').match(/^s\.created_at >= '(.*)'$/)![1];
  expect(limit).toBe('2026-02-28');
  expect('2026-03-01 21:00:00' >= limit).toBe(true);
  expect('2026-03-01T21:00:00.000Z' >= limit).toBe(true);
  expect('2026-02-27T23:59:59.000Z' >= limit).toBe(false);
});
