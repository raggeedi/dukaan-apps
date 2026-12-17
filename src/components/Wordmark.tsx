import { t } from '../i18n/i18n';

// The app's name as a logo: "Market" in dark blue and "Pro" in green (the
// icon's colours), with a small "Grow your business" line underneath.
// `onDark` is for the green header, where white and light green read better.
export function Wordmark({ onDark = false, small = false }: { onDark?: boolean; small?: boolean }) {
  return (
    <div className={`wordmark${onDark ? ' on-dark' : ''}${small ? ' small' : ''}`}>
      <span className="wordmark-name">
        <span className="wordmark-market">Market</span>
        <span className="wordmark-pro">Pro</span>
      </span>
      <span className="wordmark-tagline">{t('Grow your business')}</span>
    </div>
  );
}
