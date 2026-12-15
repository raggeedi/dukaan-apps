// The dark tab bar at the bottom. Every tab works except More, which is
// a placeholder for the settings screen we will build next.
const tabs = [
  { id: 'sell', label: 'Sell', icon: '🛒' },
  { id: 'credit', label: 'Credit', icon: '📖' },
  { id: 'stock', label: 'Stock', icon: '📦' },
  { id: 'report', label: 'Report', icon: '📊' },
  { id: 'more', label: 'More', icon: '☰' },
];

type Props = { active: string; onChange: (id: string) => void };

export function BottomNav({ active, onChange }: Props) {
  return (
    <nav className="bottom-nav">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          className={tab.id === active ? 'nav-tab active' : 'nav-tab'}
          onClick={() => onChange(tab.id)}
        >
          <span className="nav-icon">{tab.icon}</span>
          {tab.label}
        </button>
      ))}
    </nav>
  );
}
