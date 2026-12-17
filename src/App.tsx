import { useEffect, useState } from 'react';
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
import { AdminScreen } from './screens/AdminScreen';
import { LockedScreen, NewPasswordScreen, WaitingScreen, WelcomeScreen } from './access/AccessScreens';
import { passwordRecovery } from './sync/supabase';
import { currentAccess, isAdmin, refreshAccess } from './access/access';
import { whenStarted } from './sync/account';
import { t, useLang } from './i18n/i18n';
import { TablesScreen } from './restaurant/TablesScreen';
import { KitchenScreen } from './restaurant/KitchenScreen';
import { MenuScreen } from './restaurant/MenuScreen';

// Tabs that only a shop has, and tabs that only a restaurant has.
const SHOP_ONLY = ['sell', 'stock'];
const RESTAURANT_ONLY = ['tables', 'kitchen', 'menu'];

// How often the app looks again at whether the shop may be used:
// the clock every minute (offline too), and the online dates every 30 minutes.
const CLOCK_MS = 60_000;
const ONLINE_MS = 30 * 60_000;

// The app's frame: shows one screen at a time, plus the bottom tab bar.
export function App() {
  const [tab, setTab] = useState('sell');
  // The phone's language (More → Language). Changing it redraws every screen.
  useLang();

  // The shop's settings. When the currency changes in More, this query
  // re-runs, the whole app redraws, and every amount shows the new currency.
  const { data: shops } = useQuery<Shop>(
    // The current shop first (right after logging in, the phone's old shop row
    // is still there for a moment, until the online one arrives).
    'SELECT * FROM shops ORDER BY id = ? DESC LIMIT 1',
    [shopId()],
  );
  setCurrency(shops[0]?.currency ?? 'UGX');

  // May this shop use the app right now? (approved, and paid up)
  const [access, setAccess] = useState(currentAccess);
  const recheck = () => setAccess(currentAccess());
  useEffect(() => {
    whenStarted().then(recheck); // the start-up step asks online once
    const clock = setInterval(recheck, CLOCK_MS);
    const online = setInterval(() => refreshAccess().then(recheck), ONLINE_MS);
    return () => {
      clearInterval(clock);
      clearInterval(online);
    };
  }, []);

  // The admin page opens at the address ending in #admin.
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const onHash = () => setHash(location.hash);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  if (hash === '#admin' && isAdmin()) {
    return (
      <div className="app">
        <AdminScreen onClose={() => (location.hash = '')} />
      </div>
    );
  }

  // Opened from the "set a new password" email.
  if (passwordRecovery) {
    return (
      <div className="app">
        <NewPasswordScreen />
      </div>
    );
  }

  const shopName = shops[0]?.name ?? t('Your shop');
  if (access.kind !== 'open' && access.kind !== 'active') {
    return (
      <div className="app">
        {access.kind === 'logged-out' && <WelcomeScreen />}
        {(access.kind === 'waiting' || access.kind === 'rejected') && (
          <WaitingScreen shopName={shopName} rejected={access.kind === 'rejected'} onChecked={recheck} />
        )}
        {access.kind === 'ended' && <LockedScreen shopName={shopName} paidUntil={access.paidUntil} onChecked={recheck} />}
      </div>
    );
  }

  // A shop or a restaurant (picked at signup, or in More → Shop).
  const restaurant = shops[0]?.business_type === 'restaurant';
  // After switching type, a tab the other type doesn't have opens its first tab.
  const shown =
    restaurant && SHOP_ONLY.includes(tab) ? 'tables' : !restaurant && RESTAURANT_ONLY.includes(tab) ? 'sell' : tab;

  return (
    <div className="app">
      {shown === 'tables' && <TablesScreen />}
      {shown === 'kitchen' && <KitchenScreen />}
      {shown === 'menu' && <MenuScreen />}
      {shown === 'sell' && <SellScreen />}
      {shown === 'stock' && <StockScreen />}
      {shown === 'credit' && <CreditScreen />}
      {shown === 'report' && <ReportScreen restaurant={restaurant} />}
      {shown === 'more' && <MoreScreen restaurant={restaurant} onOpenCredit={() => setTab('credit')} />}
      <BottomNav active={restaurant && shown === 'credit' ? 'more' : shown} onChange={setTab} restaurant={restaurant} />
    </div>
  );
}
