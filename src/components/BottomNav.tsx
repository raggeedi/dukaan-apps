import { t } from '../i18n/i18n';
// The tab bar at the bottom: one button per screen.
// Icons are small drawings (SVG paths), so they look the same on every phone.
const tabs = [
  {
    id: 'sell',
    label: 'Sell' as const,
    icon: 'M3 4h2l2.4 10.2a2 2 0 0 0 2 1.6h7.2a2 2 0 0 0 2-1.5L20 8H6 M10 20h.01 M17 20h.01',
  },
  {
    id: 'credit',
    label: 'Credit' as const,
    icon: 'M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2z M8 7h6 M8 11h6',
  },
  {
    id: 'stock',
    label: 'Stock' as const,
    icon: 'M3 7l9-4 9 4-9 4-9-4z M3 7v10l9 4 9-4V7 M12 11v10',
  },
  {
    id: 'report',
    label: 'Report' as const,
    icon: 'M4 20V10 M10 20V4 M16 20v-7 M22 20H2',
  },
  { id: 'more', label: 'More' as const, icon: 'M5 12h.01 M12 12h.01 M19 12h.01' },
];

// Restaurant mode: the same tabs as a shop, with Menu in place of Stock.
const restaurantTabs = [
  tabs[0], // Sell
  tabs[1], // Credit
  {
    id: 'menu',
    label: 'Menu' as const,
    icon: 'M6 3h12v18H6z M9 8h6 M9 12h6 M9 16h4',
  },
  tabs[3], // Report
  tabs[4], // More
];

// cartCount: items in the sale being rung up, shown on Sell from other tabs.
type Props = { active: string; onChange: (id: string) => void; restaurant?: boolean; meat?: boolean; cartCount?: number };

export function BottomNav({ active, onChange, restaurant = false, meat = false, cartCount = 0 }: Props) {
  return (
    <nav className="bottom-nav">
      {(restaurant ? restaurantTabs : tabs).map((tab) => (
        <button
          key={tab.id}
          className={tab.id === active ? 'nav-tab active' : 'nav-tab'}
          onClick={() => onChange(tab.id)}
        >
          {tab.id === 'sell' && active !== 'sell' && cartCount > 0 && (
            <span className="nav-badge">{Math.round(cartCount)}</span>
          )}
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d={tab.icon} />
          </svg>
          {/* A meat shop: what is finished, and the stock of chicken, fish and milk. */}
          {tab.id === 'stock' && meat ? t('Meat') : t(tab.label)}
        </button>
      ))}
    </nav>
  );
}
