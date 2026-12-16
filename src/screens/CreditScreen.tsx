import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Customer } from '../db/schema';
import { formatMoney } from '../lib/money';
import { CustomerSheet } from '../components/CustomerSheet';
import { NewClientSheet } from '../components/NewClientSheet';
import { sendCreditReminder } from '../customers/creditReminder';
import { WhatsAppIcon } from '../components/WhatsAppIcon';

// A client plus their balance in the book:
// above 0 = you demand it from them, below 0 = they demand it from you.
export type CustomerWithBalance = Customer & { balance: number };

// The credit book: who you demand money from, and who demands money from you.
export function CreditScreen() {
  const [search, setSearch] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [selected, setSelected] = useState<CustomerWithBalance | null>(null);
  const [adding, setAdding] = useState(false);

  // Balance = the sum of every book entry for that client.
  const { data: clients, isLoading } = useQuery<CustomerWithBalance>(
    `SELECT c.*, COALESCE(SUM(e.amount), 0) AS balance
     FROM customers c
     LEFT JOIN credit_entries e ON e.customer_id = c.id
     WHERE c.name LIKE ? OR c.phone LIKE ?
     GROUP BY c.id
     ORDER BY balance DESC, c.name`,
    [`%${search}%`, `%${search}%`],
  );

  const open = clients.filter((c) => c.balance !== 0);
  const youDemand = clients.filter((c) => c.balance > 0).reduce((sum, c) => sum + c.balance, 0);
  const theyDemand = clients.filter((c) => c.balance < 0).reduce((sum, c) => sum - c.balance, 0);
  const shown = onlyOpen ? open : clients;

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>Credit book</h1>
        <p>Who you demand money from, and who demands from you</p>
        <div className="today two">
          <div>
            <small>You demand</small>
            <strong>{formatMoney(youDemand)}</strong>
          </div>
          <div>
            <small>Clients demand</small>
            <strong>{formatMoney(theyDemand)}</strong>
          </div>
        </div>
        <input
          className="search"
          type="search"
          placeholder="Search name or phone"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </header>

      <div className="chips page-chips">
        <button className={onlyOpen ? 'chip active' : 'chip'} onClick={() => setOnlyOpen(true)}>
          Open ({open.length})
        </button>
        <button className={!onlyOpen ? 'chip active' : 'chip'} onClick={() => setOnlyOpen(false)}>
          All clients
        </button>
      </div>

      {isLoading && <p className="empty">Loading…</p>}
      {!isLoading && shown.length === 0 && (
        <p className="empty">{onlyOpen ? 'The book is clear. 🎉' : 'No clients yet.'}</p>
      )}

      <div className="stock-list">
        {shown.map((c) => (
          <button key={c.id} className="stock-row" onClick={() => setSelected(c)}>
            <span className="avatar">{(c.name ?? '?').charAt(0).toUpperCase()}</span>
            <span className="stock-row-text">
              <strong>{c.name}</strong>
              <span>{c.phone ?? 'No phone'}</span>
            </span>
            <BalanceTag balance={c.balance} />
            {/* WhatsApp reminder, only for clients you demand money from and who have a phone.
                stopPropagation: tapping it does not also open the client's page. */}
            {c.balance > 0 && c.phone && (
              <span
                role="button"
                className="whatsapp-mini"
                aria-label={`Send ${c.name} a reminder on WhatsApp`}
                onClick={(e) => {
                  e.stopPropagation();
                  sendCreditReminder(c.id);
                }}
              >
                <WhatsAppIcon size={20} />
              </span>
            )}
          </button>
        ))}
      </div>

      <button className="cart-bar add-product-bar" onClick={() => setAdding(true)}>
        <strong>+ New client</strong>
      </button>

      {selected && <CustomerSheet customerId={selected.id} onClose={() => setSelected(null)} />}
      {adding && <NewClientSheet onClose={() => setAdding(false)} />}
    </div>
  );
}

// The small label on the right of each client.
function BalanceTag({ balance }: { balance: number }) {
  if (balance > 0)
    return (
      <span className="balance you-demand">
        {formatMoney(balance)}
        <small>you demand</small>
      </span>
    );
  if (balance < 0)
    return (
      <span className="balance client-demands">
        {formatMoney(-balance)}
        <small>client demands</small>
      </span>
    );
  return <span className="balance">Clear</span>;
}
