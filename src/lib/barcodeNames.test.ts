import { describe, expect, it, vi } from 'vitest';
import { BARCODE_CASES } from './barcodeCases';

vi.mock('../db/database', () => ({ db: {}, isOnlineShop: () => false, shopId: () => '' }));
vi.mock('../sync/supabase', () => ({ supabase: null }));
const { sharedBarcodeKey } = await import('./barcodeNames');

describe('sharedBarcodeKey', () => {
  it.each(BARCODE_CASES)('%s → %s (%s)', (code, key) => {
    expect(sharedBarcodeKey(code)).toBe(key);
  });
});
