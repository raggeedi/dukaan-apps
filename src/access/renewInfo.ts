// How shops pay MarketPro. Shown on the reminder and the "month ended" screen.
// Fill these in; an empty value shows as a blank line (______) in the app,
// and the WhatsApp button only appears once WHATSAPP_NUMBER is set.

// The monthly price, as shops should read it, e.g. 'UGX 20,000'.
export const MONTHLY_PRICE = '';

// The Mobile Money number shops send the money to, e.g. '0772 123 456'.
export const PAY_NUMBER = '0705 439 300';

// Your WhatsApp number with the country code and no + or spaces,
// e.g. '256772123456'.
export const WHATSAPP_NUMBER = '8801336046258';

export const blank = (value: string) => value || '______';

// A wa.me link that opens WhatsApp with a message already typed.
export function whatsAppLink(message: string) {
  return WHATSAPP_NUMBER ? `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}` : null;
}
