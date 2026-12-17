import { t } from '../i18n/i18n';

// The app's name as a logo: "Market" in dark blue and "Pro" in green (the
// icon's colours), with a small "Grow your business" line underneath.
// `onDark` is for the green header, where white and light green read better.
export function Wordmark({
  onDark = false,
  small = false,
  tagline = true,
}: {
  onDark?: boolean;
  small?: boolean;
  tagline?: boolean;
}) {
  return (
    <div className={`wordmark${onDark ? ' on-dark' : ''}${small ? ' small' : ''}`}>
      <span className="wordmark-name">
        <span className="wordmark-market">Market</span>
        <span className="wordmark-pro">Pro</span>
      </span>
      {tagline && <span className="wordmark-tagline">{t('Grow your business')}</span>}
    </div>
  );
}

// "© 2026 Cloud Shield Solutions, USA": the company that owns the app.
// Shown at the bottom of the login screen and of More.
export function Copyright() {
  return (
    <span className="copyright">
      © {new Date().getFullYear()}{' '}
      <a href="https://netcloudshield.com" target="_blank" rel="noopener noreferrer">
        Cloud Shield Solutions
      </a>
      , USA
    </span>
  );
}
