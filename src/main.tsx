import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PowerSyncContext } from '@powersync/react';
import {
  db,
  seedDemoProducts,
  seedDemoStock,
  seedDemoCustomers,
  seedDemoCosts,
  ensureShopAndOwner,
  demoWasCleared,
  isOnlineShop,
} from './db/database';
import { restoreCart } from './cart/keptCart';
import { startSync } from './sync/account';
import { onlineConfigured } from './sync/supabase';
import { seedDemoSales } from './db/demoSales';
import { SessionProvider } from './session/SessionContext';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { t } from './i18n/i18n';
// The app's font, saved inside the app so it works offline.
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import './styles.css';
import { registerSW } from 'virtual:pwa-register';
import { reloadWhenQuiet, setRegistration } from './lib/appUpdate';
import { startBarcodeNames } from './lib/barcodeNames';
import { startScanGuard } from './lib/scanGuard';
import { startTypedNumbers } from './lib/typedNumbers';
import { startNumberWheelGuard } from './lib/numberWheel';
import { reportError, startErrorReports } from './lib/errorReports';

// Keep the app up to date. The service worker saves the app on the phone so it
// opens offline, but a phone keeps the old copy for as long as the app stays
// open. So look for a new version when the app is opened again (and every 30
// minutes); a new version installs itself and the page reloads, once nobody is
// in the middle of something.
registerSW({
  immediate: true,
  onNeedReload: reloadWhenQuiet,
  onRegisteredSW(_url, registration) {
    setRegistration(registration);
    if (!registration) return;
    // A new version is being installed, and then the files of this one are
    // gone. This copy may stay open for a while (reloadWhenQuiet), so load the
    // scanner now: it is the only part that is loaded later.
    registration.addEventListener('updatefound', () => {
      if (navigator.serviceWorker.controller) import('./components/BarcodeScanner').catch(() => {});
    });
    const check = () => {
      if (navigator.onLine) registration.update().catch(() => {});
    };
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') check();
    });
    setInterval(check, 30 * 60_000);
  },
});

// Send a report when something goes wrong on this phone (see lib/errorReports.ts).
startErrorReports();

// This is the first code that runs when the app opens.
async function start() {
  // 1. Open the local SQLite database (creates it on first run).
  await db.init();
  // Ask the phone never to delete the shop's data by itself when it runs out
  // of space: sales that are not online yet would be gone.
  void navigator.storage?.persist?.().catch(() => {});
  if (!isOnlineShop()) {
    // 2a. Offline-only phone: make sure the shop and its owner exist.
    await ensureShopAndOwner();
  }
  // 2b. If someone is logged in, start syncing with the online shop (works
  //     offline too: it keeps trying in the background until there is internet).
  startSync();
  startBarcodeNames(); // names other shops gave to barcodes
  startScanGuard(); // a USB scan never lands in a price box
  startTypedNumbers(); // a comma or Arabic digits in a number box
  startNumberWheelGuard(); // the mouse wheel never changes a price

  // 3. Fill an empty app with demo data, unless the owner cleared it
  //    (More → Clear demo data) or this phone is linked to an online shop.
  //    Each step only adds what is missing.
  //    When online login is set up, the app shows the Welcome screen until
  //    someone logs in, so the demo would never be seen: skip it.
  if (!demoWasCleared() && !isOnlineShop() && !onlineConfigured) {
    await seedDemoProducts(); // products
    await seedDemoStock(); // their starting stock
    await seedDemoCustomers(); // two sample clients
    await seedDemoCosts(); // buying prices, for profit
    await seedDemoSales(); // 30 days of fake sales and more clients
  }

  // A sale that was being rung up when the phone closed the app.
  await restoreCart();

  // 4. Draw the app. PowerSyncContext hands the database to every screen,
  //    so any component can call useQuery() to read from it.
  //    SessionProvider remembers who is using the app (owner or cashier).
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <PowerSyncContext.Provider value={db}>
        <ErrorBoundary>
          <SessionProvider>
            <App />
          </SessionProvider>
        </ErrorBoundary>
      </PowerSyncContext.Provider>
    </StrictMode>,
  );
}

// If the phone's database can't be opened (storage full, or a private
// window that doesn't allow it), say so instead of showing a blank page.
start().catch((error) => {
  console.error('The app could not start:', error);
  reportError(error, 'start');
  const root = document.getElementById('root')!;
  root.innerHTML = '';
  const box = document.createElement('div');
  box.className = 'crash';
  const title = document.createElement('h2');
  title.textContent = t('The app could not open its data on this phone.');
  const text = document.createElement('p');
  text.textContent = t('The phone may be out of storage. Free some space (photos, videos, other apps), then open the app again.');
  const button = document.createElement('button');
  button.className = 'primary-button';
  button.textContent = t('Reload');
  button.onclick = () => location.reload();
  box.append(title, text, button);
  root.append(box);
});
