import { describe, expect, it, vi } from 'vitest';
import { BARCODE_CASES } from './barcodeCases';

vi.mock('../db/database', () => ({ db: {}, isOnlineShop: () => false, shopId: () => '' }));
vi.mock('../sync/supabase', () => ({ supabase: null }));
const { sameBarcodes, sharedBarcodeKey } = await import('./barcodeNames');

describe('sharedBarcodeKey', () => {
  it.each(BARCODE_CASES)('%s → %s (%s)', (code, key) => {
    expect(sharedBarcodeKey(code)).toBe(key);
  });
});

describe('sameBarcodes', () => {
  it('finds a packet however the scanner wrote it', () => {
    const forms = ['036000291452', '0036000291452', '00036000291452'];
    for (const code of forms) expect([...new Set(sameBarcodes(code))].sort()).toEqual([...forms].sort());
    expect(sameBarcodes(' 0036000291452 ')[0]).toBe('0036000291452');
  });
  it('keeps a shop\u2019s own codes as they are', () => {
    expect(new Set(sameBarcodes('ABC-123'))).toEqual(new Set(['ABC-123']));
    expect(new Set(sameBarcodes('00123'))).toEqual(new Set(['00123']));
  });
});
