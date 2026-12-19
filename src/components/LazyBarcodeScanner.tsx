import { lazy, Suspense, type ComponentProps } from 'react';

// The barcode reader (ZXing) is a large library that most sales never need.
// It is loaded the first time the camera is opened, so the app opens faster
// on slow phones. The service worker still keeps it on the phone for offline.
const Scanner = lazy(() => import('./BarcodeScanner').then((m) => ({ default: m.BarcodeScanner })));

export function BarcodeScanner(props: ComponentProps<typeof Scanner>) {
  return (
    <Suspense fallback={<div className="scanner" />}>
      <Scanner {...props} />
    </Suspense>
  );
}
