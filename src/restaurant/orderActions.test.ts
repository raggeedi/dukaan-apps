import { describe, expect, it, vi } from 'vitest';

// orderActions talks to the phone's database; these tests only use the plain
// helpers, so the database is left out.
vi.mock('../db/database', () => ({ db: {}, shopId: () => 'shop', currentStaffId: () => null }));
const { minutesSince, orderName, tableLabel, timeMs } = await import('./orderActions');

describe('minutesSince', () => {
  const now = Date.UTC(2026, 11, 19, 14, 30, 0);
  it('reads phone times and online times the same way', () => {
    expect(timeMs('2026-12-19 14:00:00')).toBe(Date.UTC(2026, 11, 19, 14, 0, 0));
    expect(timeMs('2026-12-19 14:00:00.000Z')).toBe(Date.UTC(2026, 11, 19, 14, 0, 0));
  });
  it('counts whole minutes', () => {
    expect(minutesSince('2026-12-19 14:00:00', now)).toBe(30);
    expect(minutesSince('2026-12-19 14:29:31', now)).toBe(0);
  });
  it('never goes below 0 when a phone clock is ahead', () => {
    expect(minutesSince('2026-12-19 14:35:00', now)).toBe(0);
  });
});

describe('tableLabel', () => {
  it('reads every way of writing table 4 as the same table', () => {
    for (const typed of ['4', ' 4 ', '04', 'Table 4', 'table4', 'Miis 4', 'miiska 4']) expect(tableLabel(typed)).toBe('4');
  });
  it('keeps names, places and phone numbers as typed', () => {
    for (const typed of ['blue shirt', '4 men outside', '0634441234']) expect(tableLabel(typed)).toBe(typed);
    expect(orderName({ label: '0634441234', number: 3 })).toBe('0634441234');
  });
});
