import { t, type Text } from '../i18n/i18n';
import type { Product } from '../db/schema';
import { hasStock } from '../meat/noStock';
import type { ReturnReason } from './saveReturn';

// Why a sale was cancelled or items were taken back. The same words on the
// sale, the Report, the client's credit history and the receipt.
export const RETURN_REASONS: { id: ReturnReason; icon: string; label: Text; note: Text; noStock: Text; short: Text }[] = [
  { id: 'mistake', icon: '✍️', label: 'Wrong sale', note: 'Written by mistake. Goes back in stock.', noStock: 'Written by mistake.', short: 'Wrong sale' },
  { id: 'returned', icon: '↩️', label: 'Customer brought it back', note: 'Still good. Goes back in stock.', noStock: 'Still good. It can be sold again.', short: 'Brought back' },
  { id: 'broken', icon: '💔', label: 'Broken or spoiled', note: 'Not put back in stock. Counted as lost.', noStock: 'It can’t be sold again.', short: 'Broken or spoiled' },
];

// What happens to the items. Goat, beef and camel have no stock to go back in.
export const reasonNote = (r: (typeof RETURN_REASONS)[number], products: Product[]) => t(products.some(hasStock) ? r.note : r.noStock);
export const reasonShort = (id: string | null | undefined) => t(RETURN_REASONS.find((r) => r.id === id)?.short ?? 'Brought back');
