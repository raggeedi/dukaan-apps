import { t } from '../i18n/i18n';

// The owner's staff row is made with the English name "Owner": show it in the
// phone's language ("Milkiile"). Names people typed stay as they are.
export const staffName = (name: string | null | undefined) => (name === 'Owner' ? t('Owner') : (name ?? ''));
