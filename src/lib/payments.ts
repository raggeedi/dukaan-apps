// The ways a buyer can pay. To add one (e.g. bank card), add a line here.
export const PAYMENT_METHODS = [
  { id: 'cash', label: 'Cash', icon: '💵' },
  { id: 'airtel', label: 'Airtel Money', icon: '📲' },
  { id: 'momo', label: 'MTN MoMo', icon: '📱' },
] as const;

// "cash" | "airtel" | "momo", made from the list above.
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]['id'];
