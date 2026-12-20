import { beforeEach, describe, expect, it, vi } from 'vitest';

// No Supabase in these tests: reports only wait on the phone.
vi.mock('../sync/supabase', () => ({ supabase: null }));
vi.mock('../db/database', () => ({ isOnlineShop: () => true, shopId: () => 'shop-1' }));
vi.mock('./appUpdate', () => ({ APP_VERSION: 'test' }));
globalThis.location = { pathname: '/', hash: '' } as Location;
const { reportError, waitingReports, describeError } = await import('./errorReports');

beforeEach(() => localStorage.clear());

describe('error reports', () => {
  it('keeps a report on the phone until it can be sent', () => {
    reportError(new TypeError('x is undefined'), 'crash');
    const [r] = waitingReports();
    expect(r).toMatchObject({ kind: 'crash', message: 'TypeError: x is undefined', times: 1, shop: 'shop-1' });
    expect(r.stack).toContain('errorReports.test');
  });

  it('counts the same error instead of saving it again', () => {
    for (let i = 0; i < 5; i++) reportError(new Error('Same'), 'sync', 'sales');
    expect(waitingReports()).toHaveLength(1);
    expect(waitingReports()[0]).toMatchObject({ message: 'sales: Same', times: 5 });
  });

  it('keeps at most 30 waiting reports, the newest ones', () => {
    for (let i = 0; i < 40; i++) reportError(new Error(`Error ${i}`));
    const list = waitingReports();
    expect(list).toHaveLength(30);
    expect(list.at(-1)?.message).toBe('Error 39');
  });

  it('skips errors that are not ours', () => {
    reportError('Script error.');
    reportError(new Error('ResizeObserver loop completed with undelivered notifications.'));
    expect(waitingReports()).toEqual([]);
  });

  it('reads Supabase errors, which are not Error objects', () => {
    expect(describeError({ message: 'new row violates row-level security policy', code: '42501' }).message).toBe(
      'new row violates row-level security policy (code 42501)',
    );
  });
});
