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

// Restaurant mode: Tables, Kitchen and Menu take the place of Sell, Credit
// and Stock (the credit book opens from More).
const restaurantTabs = [
  {
    id: 'tables',
    label: 'Tables' as const,
    icon: 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z',
  },
  {
    id: 'kitchen',
    label: 'Kitchen' as const,
    icon: 'M6 13h12v7H6z M6 13a4 4 0 0 1 1-8 5 5 0 0 1 10 0 4 4 0 0 1 1 8',
  },
  {
    id: 'menu',
    label: 'Menu' as const,
    icon: 'M6 3h12v18H6z M9 8h6 M9 12h6 M9 16h4',
  },
  tabs[3], // Report
  tabs[4], // More
];

type Props = { active: string; onChange: (id: string) => void; restaurant?: boolean };

export function BottomNav({ active, onChange, restaurant = false }: Props) {
  return (
    <nav className="bottom-nav">
      {(restaurant ? restaurantTabs : tabs).map((tab) => (
        <button
          key={tab.id}
          className={tab.id === active ? 'nav-tab active' : 'nav-tab'}
          onClick={() => onChange(tab.id)}
        >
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
          {t(tab.label)}
        </button>
      ))}
    </nav>
  );
}
