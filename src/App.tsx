import { useState } from 'react';
import { BottomNav } from './components/BottomNav';
import { SellScreen } from './screens/SellScreen';

// The app's frame: shows one screen at a time, plus the bottom tab bar.
export function App() {
  const [tab, setTab] = useState('sell');

  return (
    <div className="app">
      {tab === 'sell' ? <SellScreen /> : <ComingSoon name={tab} />}
      <BottomNav active={tab} onChange={setTab} />
    </div>
  );
}

function ComingSoon({ name }: { name: string }) {
  return <p className="empty">The {name} screen is coming soon.</p>;
}
