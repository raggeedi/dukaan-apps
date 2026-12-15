import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Customer } from '../db/schema';
import { formatMoney } from '../lib/money';
import { PAYMENT_METHODS, type PaymentMethod } from '../lib/payments';
import { addCustomer } from '../customers/customerActions';

export type CheckoutChoice = {
  customerId: string | null; // null = walk-in
  paidBy: PaymentMethod;
  cashGiven: number | null;
};

type Props = {
  total: number;
  onConfirm: (choice: CheckoutChoice) => void;
  onBack: () => void;
};

// The second step of selling, after the cart:
// 1) who is buying (walk-in or a saved client), 2) how they pay, 3) change.
export function CheckoutSheet({ total, onConfirm, onBack }: Props) {
  const [buyer, setBuyer] = useState<'walkin' | 'client'>('walkin');
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [addingClient, setAddingClient] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [paidBy, setPaidBy] = useState<PaymentMethod>('cash');
  const [cashGiven, setCashGiven] = useState('');

  // Clients whose name or phone matches the search box.
  const { data: clients } = useQuery<Customer>(
    `SELECT * FROM customers WHERE name LIKE ? OR phone LIKE ? ORDER BY name LIMIT 20`,
    [`%${search}%`, `%${search}%`],
  );

  // Change = cash handed over minus the total. Negative means not enough yet.
  const given = Number(cashGiven) || 0;
  const change = given - total;
  // Handy buttons: the exact amount and the next round notes above the total.
  const quickAmounts = [total, ...[1000, 2000, 5000, 10000, 20000, 50000].filter((n) => n > total)].slice(0, 4);

  const buyerReady = buyer === 'walkin' || customerId !== null;
  const isClient = buyer === 'client' && customerId !== null;
  // A client may pay less: the rest goes on credit. A walk-in must pay in full.
  const paymentReady = paidBy !== 'cash' || (cashGiven !== '' && (change >= 0 || isClient));
  const shortOnCredit = paidBy === 'cash' && cashGiven !== '' && change < 0 && isClient;

  async function saveNewClient() {
    if (newName.trim() === '') return;
    const id = await addCustomer(newName.trim(), newPhone.trim());
    setCustomerId(id); // Select the new client straight away.
    setAddingClient(false);
    setNewName('');
    setNewPhone('');
    setSearch('');
  }

  function confirm() {
    onConfirm({
      customerId: buyer === 'client' ? customerId : null,
      paidBy,
      cashGiven: paidBy === 'cash' ? given : null,
    });
  }

  return (
    <div className="sheet-backdrop" onClick={onBack}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>Checkout</h2>
          <button className="link-button" onClick={onBack}>Back to cart</button>
        </div>
        <div className="checkout-total">{formatMoney(total)}</div>

        {/* ---- 1. Who is buying ---- */}
        <h3>Who is buying?</h3>
        <div className="segmented">
          <button className={buyer === 'walkin' ? 'active' : ''} onClick={() => setBuyer('walkin')}>
            🚶 Walk-in
          </button>
          <button className={buyer === 'client' ? 'active' : ''} onClick={() => setBuyer('client')}>
            👤 Client
          </button>
        </div>

        {buyer === 'client' && !addingClient && (
          <div className="client-picker">
            <input
              type="search"
              placeholder="Search name or phone"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {clients.map((c) => (
              <button
                key={c.id}
                className={c.id === customerId ? 'client-row selected' : 'client-row'}
                onClick={() => setCustomerId(c.id)}
              >
                <strong>{c.name}</strong>
                <span>{c.phone}</span>
              </button>
            ))}
            <button className="link-button" onClick={() => setAddingClient(true)}>
              + Add new client
            </button>
          </div>
        )}

        {buyer === 'client' && addingClient && (
          <div className="client-picker">
            <input placeholder="Client name" value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
            <input
              placeholder="Phone (optional)"
              inputMode="tel"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
            />
            <div className="count-row">
              <button className="link-button" onClick={() => setAddingClient(false)}>Cancel</button>
              <button className="secondary-button" disabled={newName.trim() === ''} onClick={saveNewClient}>
                Save client
              </button>
            </div>
          </div>
        )}

        {/* ---- 2. How are they paying ---- */}
        <h3>How are they paying?</h3>
        <div className="pay-methods">
          {PAYMENT_METHODS.map((m) => (
            <button
              key={m.id}
              className={`pay-method ${m.id} ${paidBy === m.id ? 'active' : ''}`}
              onClick={() => setPaidBy(m.id)}
            >
              <span>{m.icon}</span>
              {m.label}
            </button>
          ))}
        </div>

        {/* ---- 3. Cash given and change (cash only) ---- */}
        {paidBy === 'cash' && (
          <>
            <h3>Cash given</h3>
            <input
              className="cash-input"
              type="number"
              inputMode="numeric"
              placeholder="Amount received"
              value={cashGiven}
              onChange={(e) => setCashGiven(e.target.value)}
            />
            <div className="chips quick-cash">
              {quickAmounts.map((n) => (
                <button key={n} className="chip" onClick={() => setCashGiven(String(n))}>
                  {n === total ? 'Exact' : n.toLocaleString('en-US')}
                </button>
              ))}
            </div>
            {cashGiven !== '' && change >= 0 && (
              <div className="change-box">
                <span>Change to give</span>
                <strong>{formatMoney(change)}</strong>
              </div>
            )}
            {cashGiven !== '' && change < 0 && (
              // Short: a client's shortfall goes to the lend book; a walk-in can't.
              <div className={isClient ? 'change-box credit' : 'change-box short'}>
                <span>{isClient ? 'Goes on credit' : 'Still short'}</span>
                <strong>{formatMoney(-change)}</strong>
              </div>
            )}
            {cashGiven !== '' && change < 0 && !isClient && (
              <p className="sheet-note">Choose a client to put the rest on credit.</p>
            )}
          </>
        )}

        <button className="primary-button" disabled={!buyerReady || !paymentReady} onClick={confirm}>
          {shortOnCredit
            ? `Confirm · ${formatMoney(-change)} on credit`
            : `Confirm payment · ${formatMoney(total)}`}
        </button>
      </div>
    </div>
  );
}
