import { useEffect, useState } from 'react';
import { useQuery } from '@powersync/react';
import { shopId } from './db/database';
import type { Shop } from './db/schema';
import { applyShopSettings } from './lib/shopMoney';
import { useMeatMark } from './meat/useMeatMark';
import { BottomNav } from './components/BottomNav';
import { SellScreen } from './screens/SellScreen';
import { useCart, type CartLine } from './cart/useCart';
import { StockScreen } from './screens/StockScreen';
import { CreditScreen } from './screens/CreditScreen';
import { ReportScreen } from './screens/ReportScreen';
import { MoreScreen } from './screens/MoreScreen';
import { AdminScreen } from './screens/AdminScreen';
import { LockedScreen, NewPasswordScreen, WaitingScreen, WelcomeScreen } from './access/AccessScreens';
import { passwordRecovery } from './sync/supabase';
import { currentAccess, isAdmin } from './access/access';
import { checkStillMember, lookAgain, whenStarted } from './sync/account';
import { t, useLang } from './i18n/i18n';
import { MeatScreen } from './meat/MeatScreen';
import { sellsWithoutStock } from './meat/noStock';
import { MenuScreen } from './restaurant/MenuScreen';
import { setPlateMode } from './lib/units';
import { updateNow, useNewVersion } from './lib/appUpdate';
import { insidePage, useBackButton } from './lib/backButton';

// Tabs that only a shop has, and tabs that only a restaurant has.
const SHOP_ONLY = ['stock'];
const RESTAURANT_ONLY = ['menu'];

// How often the app looks again at whether the shop may be used:
// the clock every minute (offline too), and the online dates every 30 minutes.
const CLOCK_MS = 60_000;
const ONLINE_MS = 30 * 60_000;

// The app's frame: shows one screen at a time, plus the bottom tab bar.
export function App() {
  const [tab, setTab] = useState('sell');
  useBackButton(() => setTab('sell'));
  // Tapping the tab you are on, from a page inside it (an order, the costs),
  // starts the tab again: a waiter in an order taps Sell to see the menu.
  const [fresh, setFresh] = useState(0);
  // The sale being rung up: kept here, so it is still there after a look at
  // another tab.
  const cart = useCart();
  // A newer version is online: a bar on top offers it (see lib/appUpdate.ts).
  const newVersion = useNewVersion();
  const updateBar = newVersion && (
    <button className="update-bar" onClick={() => void updateNow()}>
      🔄 {t('A new version of the app is ready. Tap to update.')}
    </button>
  );
  // The phone's language (More → Language). Changing it redraws every screen.
  useLang();

  // The shop's settings. When the money or ways to pay change in More, this query
  // re-runs, the whole app redraws, and every amount shows the new currency.
  const { data: shops } = useQuery<Shop>(
    // The current shop first (right after logging in, the phone's old shop row
    // is still there for a moment, until the online one arrives).
    'SELECT * FROM shops ORDER BY id = ? DESC LIMIT 1',
    [shopId()],
  );
  applyShopSettings(shops[0]);
  useMeatMark(shops[0]);

  // May this shop use the app right now? (approved, and paid up)
  const [access, setAccess] = useState(currentAccess);
  const recheck = () => setAccess(currentAccess());
  useEffect(() => {
    whenStarted().then(recheck); // the start-up step asks online once
    const clock = setInterval(recheck, CLOCK_MS);
    const ask = () => {
      void lookAgain().then(recheck);
      void checkStillMember().catch(() => {});
    };
    const online = setInterval(ask, ONLINE_MS);
    // Back from another app, maybe from fixing the phone's date and time.
    const onShow = () => document.visibilityState === 'visible' && ask();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      clearInterval(clock);
      clearInterval(online);
      document.removeEventListener('visibilitychange', onShow);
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
        {updateBar}
        <AdminScreen onClose={() => (location.hash = '')} />
      </div>
    );
  }

  // Opened from the "set a new password" email.
  if (passwordRecovery) {
    return (
      <div className="app">
        {updateBar}
        <NewPasswordScreen />
      </div>
    );
  }

  const shopName = shops[0]?.name ?? t('Your shop');
  if (access.kind !== 'open' && access.kind !== 'active') {
    return (
      <div className="app">
        {updateBar}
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
    (restaurant && SHOP_ONLY.includes(tab)) || (!restaurant && RESTAURANT_ONLY.includes(tab)) ? 'sell' : tab;
  // In a restaurant, food sold in parts reads "½ plate" instead of "½ kg".
  setPlateMode(restaurant);
  const meat = sellsWithoutStock();

  // A cancelled sale, rung up again: its items go in the (empty) cart.
  function sellAgain(lines: CartLine[]) {
    if (cart.lines.length > 0) return false;
    for (const line of lines) cart.setQty(line.product, line.qty);
    setTab('sell');
    return true;
  }

  function openTab(id: string) {
    if (id === shown && insidePage()) setFresh(fresh + 1);
    setTab(id);
    // Every tab opens at its top, not as far down as the last one was.
    window.scrollTo(0, 0);
  }

  return (
    <div className="app">
      {updateBar}
      {shown === 'menu' && <MenuScreen />}
      {shown === 'sell' && <SellScreen key={fresh} cart={cart} restaurant={restaurant} onOpenMenu={() => openTab('menu')} />}
      {shown === 'stock' && (meat ? <MeatScreen /> : <StockScreen />)}
      {shown === 'credit' && <CreditScreen />}
      {shown === 'report' && <ReportScreen key={fresh} restaurant={restaurant} onSellAgain={sellAgain} />}
      {shown === 'more' && <MoreScreen restaurant={restaurant} />}
      <BottomNav active={shown} onChange={openTab} restaurant={restaurant} meat={meat} cartCount={cart.itemCount} />
    </div>
  );
}
