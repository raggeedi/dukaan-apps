import { Component, type ReactNode } from 'react';
import { t } from '../i18n/i18n';
import { reportError } from '../lib/errorReports';

type Props = { children: ReactNode; fallback?: (reload: () => void) => ReactNode };

// Catches a screen that crashes while drawing (a bug, or a part of the app
// that could not be loaded), so the phone shows a way back instead of a blank
// white page. The shop's data is in the phone's database and is not touched.
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error('A screen crashed:', error);
    reportError(error, 'crash');
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const reload = () => location.reload();
    if (this.props.fallback) return this.props.fallback(reload);
    return (
      <div className="crash">
        <h2>{t('Something went wrong on this screen.')}</h2>
        <p>{t('Your sales and data are safe on this phone. Tap Reload to open the app again.')}</p>
        <button className="primary-button" onClick={reload}>
          {t('Reload')}
        </button>
      </div>
    );
  }
}
