import { describe, expect, it, vi } from 'vitest';

vi.mock('../db/database', () => ({ db: {}, shopId: () => 'shop' }));
vi.mock('../i18n/i18n', () => ({ t: (s: string) => s, tWord: (s: string) => s, getLang: () => 'en' }));
const { whatsAppNumber } = await import('./creditReminder');

describe('whatsAppNumber', () => {
  const somaliland = { country: 'SL', currency: 'USD' };
  it.each(['063 418 5520', '63 418 5520', '+252 63 418 5520', '00252634185520', '252634185520', '+252 (0)63 418 5520'])('%s is one Somaliland number', (phone) => {
    expect(whatsAppNumber(phone, somaliland)).toBe('252634185520');
  });
  it('uses the shop’s country, and leaves numbers from abroad alone', () => {
    expect(whatsAppNumber('0759 220311', { currency: 'UGX' })).toBe('256759220311');
    expect(whatsAppNumber('759220311', { country: 'KE' })).toBe('254759220311');
    expect(whatsAppNumber('01712 345678', { country: 'BD' })).toBe('8801712345678');
    expect(whatsAppNumber('+254 712 345678', somaliland)).toBe('254712345678');
    expect(whatsAppNumber('254712345678', somaliland)).toBe('254712345678');
    expect(whatsAppNumber('+45 12 34 56 78', somaliland)).toBe('4512345678');
  });
  it('never guesses a country it does not know', () => {
    expect(whatsAppNumber('0759 220311', { country: 'OTHER', currency: 'USD' })).toBe('');
    expect(whatsAppNumber('+44 7700 900123', { country: 'OTHER' })).toBe('447700900123');
    expect(whatsAppNumber('12', somaliland)).toBe('');
  });
});
