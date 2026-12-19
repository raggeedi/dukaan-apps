import { lazy, Suspense, type ComponentProps } from 'react';
import { ErrorBoundary } from './ErrorBoundary';
import { t } from '../i18n/i18n';

// The barcode reader (ZXing) is a large library that most sales never need.
// It is loaded the first time the camera is opened, so the app opens faster
// on slow phones. The service worker still keeps it on the phone for offline.
const Scanner = lazy(() => import('./BarcodeScanner').then((m) => ({ default: m.BarcodeScanner })));

export function BarcodeScanner(props: ComponentProps<typeof Scanner>) {
  return (
    // Not loaded (e.g. no internet right after an update): say so, with a way out.
    <ErrorBoundary
      fallback={() => (
        <div className="scanner">
          <div className="scanner-top">
            <strong>{t('Scan barcode')}</strong>
            <button type="button" className="link-button light" onClick={props.onClose}>
              {t('Close')}
            </button>
          </div>
          <p className="scanner-help">{t('The scanner could not be opened. Connect to the internet once, then try again.')}</p>
        </div>
      )}
    >
      <Suspense fallback={<div className="scanner" />}>
        <Scanner {...props} />
      </Suspense>
    </ErrorBoundary>
  );
}
