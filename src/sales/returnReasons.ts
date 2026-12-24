import { t, type Text } from '../i18n/i18n';
import type { ReturnReason } from './saveReturn';

// Why a sale was cancelled or items were taken back. The same words on the
// sale, the Report, the client's credit history and the receipt.
export const RETURN_REASONS: { id: ReturnReason; icon: string; label: Text; note: Text; short: Text }[] = [
  { id: 'mistake', icon: '✍️', label: 'Wrong sale', note: 'Written by mistake. Goes back in stock.', short: 'Wrong sale' },
  { id: 'returned', icon: '↩️', label: 'Customer brought it back', note: 'Still good. Goes back in stock.', short: 'Brought back' },
  { id: 'broken', icon: '💔', label: 'Broken or spoiled', note: 'Not put back in stock. Counted as lost.', short: 'Broken or spoiled' },
];

export const reasonShort = (id: string | null | undefined) => t(RETURN_REASONS.find((r) => r.id === id)?.short ?? 'Brought back');
