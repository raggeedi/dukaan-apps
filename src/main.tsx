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
import { startSync } from './sync/account';
import { seedDemoSales } from './db/demoSales';
import { SessionProvider } from './session/SessionContext';
import { App } from './App';
// The app's font, saved inside the app so it works offline.
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '@fontsource/plus-jakarta-sans/800.css';
import './styles.css';

// This is the first code that runs when the app opens.
async function start() {
  // 1. Open the local SQLite database (creates it on first run).
  await db.init();
  if (isOnlineShop()) {
    // 2a. This phone is linked to an online shop: the shop, staff and all
    //     data come from Supabase. Start syncing (works offline too: it
    //     keeps trying in the background until there is internet).
    startSync();
  } else {
    // 2b. Offline-only phone: make sure the shop and its owner exist.
    await ensureShopAndOwner();
  }

  // 3. Fill an empty app with demo data, unless the owner cleared it
  //    (More → Clear demo data) or this phone is linked to an online shop.
  //    Each step only adds what is missing.
  if (!demoWasCleared() && !isOnlineShop()) {
    await seedDemoProducts(); // products
    await seedDemoStock(); // their starting stock
    await seedDemoCustomers(); // two sample clients
    await seedDemoCosts(); // buying prices, for profit
    await seedDemoSales(); // 30 days of fake sales and more clients
  }

  // 4. Draw the app. PowerSyncContext hands the database to every screen,
  //    so any component can call useQuery() to read from it.
  //    SessionProvider remembers who is using the app (owner or cashier).
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <PowerSyncContext.Provider value={db}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </PowerSyncContext.Provider>
    </StrictMode>,
  );
}

start();
