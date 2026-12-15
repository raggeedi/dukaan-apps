import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Customer } from '../db/schema';
import { formatMoney } from '../lib/money';
import { CustomerSheet } from '../components/CustomerSheet';
import { NewClientSheet } from '../components/NewClientSheet';

// A client plus how much they owe right now.
export type CustomerWithBalance = Customer & { balance: number };

// The lend book: who owes the shop money, and how much.
export function CreditScreen() {
  const [search, setSearch] = useState('');
  const [onlyOwing, setOnlyOwing] = useState(true);
  const [selected, setSelected] = useState<CustomerWithBalance | null>(null);
  const [adding, setAdding] = useState(false);

  // Balance = the sum of every credit entry for that client
  // (+ when they took goods on credit, − when they paid back).
  const { data: clients, isLoading } = useQuery<CustomerWithBalance>(
    `SELECT c.*, COALESCE(SUM(e.amount), 0) AS balance
     FROM customers c
     LEFT JOIN credit_entries e ON e.customer_id = c.id
     WHERE c.name LIKE ? OR c.phone LIKE ?
     GROUP BY c.id
     ORDER BY balance DESC, c.name`,
    [`%${search}%`, `%${search}%`],
  );

  const owing = clients.filter((c) => c.balance > 0);
  const totalOwed = owing.reduce((sum, c) => sum + c.balance, 0);
  const shown = onlyOwing ? owing : clients;

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>Credit book</h1>
        <p>
          {formatMoney(totalOwed)} owed · {owing.length} client{owing.length === 1 ? '' : 's'}
        </p>
        <input
          className="search"
          type="search"
          placeholder="Search name or phone"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="chips">
          <button className={onlyOwing ? 'chip active' : 'chip'} onClick={() => setOnlyOwing(true)}>
            Owing ({owing.length})
          </button>
          <button className={!onlyOwing ? 'chip active' : 'chip'} onClick={() => setOnlyOwing(false)}>
            All clients
          </button>
        </div>
      </header>

      {isLoading && <p className="empty">Loading…</p>}
      {!isLoading && shown.length === 0 && (
        <p className="empty">{onlyOwing ? 'Nobody owes you money. 🎉' : 'No clients yet.'}</p>
      )}

      <div className="stock-list">
        {shown.map((c) => (
          <button key={c.id} className="stock-row" onClick={() => setSelected(c)}>
            <span className="avatar">{(c.name ?? '?').charAt(0).toUpperCase()}</span>
            <span className="stock-row-text">
              <strong>{c.name}</strong>
              <span>{c.phone ?? 'No phone'}</span>
            </span>
            <span className={c.balance > 0 ? 'balance owes' : 'balance'}>
              {c.balance > 0 ? formatMoney(c.balance) : 'Paid up'}
            </span>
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
