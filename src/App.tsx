import { useState } from 'react';
import { useQuery } from '@powersync/react';
import { shopId } from './db/database';
import type { Shop } from './db/schema';
import { setCurrency } from './lib/money';
import { BottomNav } from './components/BottomNav';
import { SellScreen } from './screens/SellScreen';
import { StockScreen } from './screens/StockScreen';
import { CreditScreen } from './screens/CreditScreen';
import { ReportScreen } from './screens/ReportScreen';
import { MoreScreen } from './screens/MoreScreen';

// The app's frame: shows one screen at a time, plus the bottom tab bar.
export function App() {
  const [tab, setTab] = useState('sell');

  // The shop's settings. When the currency changes in More, this query
  // re-runs, the whole app redraws, and every amount shows the new currency.
  const { data: shops } = useQuery<Shop>(
    // The current shop first (right after logging in, the phone's old shop row
    // is still there for a moment, until the online one arrives).
    'SELECT * FROM shops ORDER BY id = ? DESC LIMIT 1',
    [shopId()],
  );
  setCurrency(shops[0]?.currency ?? 'UGX');

  return (
    <div className="app">
      {tab === 'sell' && <SellScreen />}
      {tab === 'stock' && <StockScreen />}
      {tab === 'credit' && <CreditScreen />}
      {tab === 'report' && <ReportScreen />}
      {tab === 'more' && <MoreScreen />}
      <BottomNav active={tab} onChange={setTab} />
    </div>
  );
}
