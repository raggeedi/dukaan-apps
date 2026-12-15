import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { PowerSyncContext } from '@powersync/react';
import { db, seedDemoProducts, seedDemoStock, seedDemoCustomers, seedDemoCosts } from './db/database';
import { seedDemoSales } from './db/demoSales';
import { App } from './App';
import './styles.css';

// This is the first code that runs when the app opens.
async function start() {
  // 1. Open the local SQLite database (creates it on first run).
  await db.init();
  // 2. Add sample products if the database is empty.
  await seedDemoProducts();
  // 3. Give the demo products a starting stock count (only the first time).
  await seedDemoStock();
  //    ...and two sample clients.
  await seedDemoCustomers();
  //    ...and demo buying prices, for profit on the Report.
  await seedDemoCosts();
  //    ...and 30 days of fake sales and clients (remove for a real shop).
  await seedDemoSales();

  // 4. Draw the app. PowerSyncContext hands the database to every screen,
  //    so any component can call useQuery() to read from it.
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <PowerSyncContext.Provider value={db}>
        <App />
      </PowerSyncContext.Provider>
    </StrictMode>,
  );
}

start();
