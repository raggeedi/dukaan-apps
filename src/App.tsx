import { useState } from 'react';
import { BottomNav } from './components/BottomNav';
import { SellScreen } from './screens/SellScreen';
import { StockScreen } from './screens/StockScreen';
import { CreditScreen } from './screens/CreditScreen';
import { ReportScreen } from './screens/ReportScreen';

// The app's frame: shows one screen at a time, plus the bottom tab bar.
export function App() {
  const [tab, setTab] = useState('sell');

  return (
    <div className="app">
      {tab === 'sell' && <SellScreen />}
      {tab === 'stock' && <StockScreen />}
      {tab === 'credit' && <CreditScreen />}
      {tab === 'report' && <ReportScreen />}
      {tab === 'more' && <ComingSoon name={tab} />}
      <BottomNav active={tab} onChange={setTab} />
    </div>
  );
}

function ComingSoon({ name }: { name: string }) {
  return <p className="empty">The {name} screen is coming soon.</p>;
}
