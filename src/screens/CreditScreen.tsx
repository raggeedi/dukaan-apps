import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Customer } from '../db/schema';
import { formatMoney } from '../lib/money';
import { GrowingList } from '../components/GrowingList';
import { CustomerSheet } from '../components/CustomerSheet';
import { NewClientSheet } from '../components/NewClientSheet';
import { OldDebtsSheet } from '../components/OldDebtsSheet';
import { useSession } from '../session/SessionContext';
import { sendCreditReminder } from '../customers/creditReminder';
import { WhatsAppIcon } from '../components/WhatsAppIcon';
import { t } from '../i18n/i18n';

// A client plus their balance in the book:
// above 0 = you demand it from them, below 0 = they demand it from you.
export type CustomerWithBalance = Customer & { balance: number };

// The credit book: who you demand money from, and who demands money from you.
export function CreditScreen() {
  const [search, setSearch] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [selected, setSelected] = useState<CustomerWithBalance | null>(null);
  const [adding, setAdding] = useState(false);
  const [oldDebts, setOldDebts] = useState(false);
  const { isOwner } = useSession();

  // Balance = the sum of every book entry for that client.
  const { data: clients, isLoading } = useQuery<CustomerWithBalance>(
    `SELECT c.*, COALESCE(e.amount, 0) AS balance
     FROM customers c
     LEFT JOIN (SELECT customer_id, SUM(amount) AS amount FROM credit_entries GROUP BY customer_id) e ON e.customer_id = c.id
     -- joined into another client: hidden, unless something is still on it
     WHERE c.joined_to IS NULL OR COALESCE(e.amount, 0) <> 0
     ORDER BY balance DESC, c.name`,
  );

  const open = clients.filter((c) => c.balance !== 0);
  const youDemand = clients.filter((c) => c.balance > 0).reduce((sum, c) => sum + c.balance, 0);
  const theyDemand = clients.filter((c) => c.balance < 0).reduce((sum, c) => sum - c.balance, 0);
  // Searching looks through every client: one who owes nothing must be found
  // too. The totals above stay those of the whole book.
  const words = search.trim().toLowerCase();
  const digits = words.replace(/[\s+-]/g, '');
  const searching = words !== '';
  const found = clients.filter(
    (c) => (c.name ?? '').toLowerCase().includes(words) || (/^\d+$/.test(digits) && (c.phone ?? '').replace(/\D/g, '').includes(digits)),
  );
  const shown = searching ? found : onlyOpen ? open : clients;
  const pick = (justOpen: boolean) => {
    setOnlyOpen(justOpen);
    setSearch('');
  };

  return (
    <div className="screen">
      <header className="sell-header">
        <h1>{t('Credit book')}</h1>
        <p>{t('Who you demand money from, and who demands from you')}</p>
        <div className="today two">
          <div>
            <small>{t('You demand')}</small>
            <strong>{formatMoney(youDemand)}</strong>
          </div>
          <div>
            <small>{t('Clients demand')}</small>
            <strong>{formatMoney(theyDemand)}</strong>
          </div>
        </div>
        <input
          className="search"
          type="search"
          placeholder={t('Search name or phone')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </header>

      <div className="chips page-chips">
        <button className={onlyOpen && !searching ? 'chip active' : 'chip'} onClick={() => pick(true)}>
          {t('Open ({n})', { n: open.length })}
        </button>
        <button className={!onlyOpen || searching ? 'chip active' : 'chip'} onClick={() => pick(false)}>
          {t('All clients')}
        </button>
      </div>

      {/* A new shop copies its paper book here (owner only). */}
      {isOwner && !searching && (
        <button className="old-debts-button" onClick={() => setOldDebts(true)}>
          <span>📒</span>
          <span>
            <strong>{t('Write in old debts')}</strong>
            <small>{t('What you demanded from clients before, from your paper book')}</small>
          </span>
          <span className="shop-row-arrow">›</span>
        </button>
      )}

      {isLoading && <p className="empty">{t('Loading…')}</p>}
      {!isLoading && shown.length === 0 && (
        <p className="empty">{searching ? t('No client found.') : onlyOpen ? t('The book is clear. 🎉') : t('No clients yet.')}</p>
      )}

      <div className="stock-list">
        <GrowingList items={shown}>
          {(c) => (
            <button key={c.id} className="stock-row" onClick={() => setSelected(c)}>
              <span className="avatar">{(c.name ?? '?').charAt(0).toUpperCase()}</span>
              <span className="stock-row-text">
                <strong>{c.name}</strong>
                <span>{c.phone ?? t('No phone')}</span>
              </span>
              {/* Together: on a small phone both go under a long name. */}
              <span className="row-end">
                <BalanceTag balance={c.balance} />
                {/* WhatsApp reminder, only for clients you demand money from and who have a phone.
                    stopPropagation: tapping it does not also open the client's page. */}
                {c.balance > 0 && c.phone && (
                  <span
                    role="button"
                    className="whatsapp-mini"
                    aria-label={t('Send {name} a reminder on WhatsApp', { name: c.name ?? '' })}
                    onClick={(e) => {
                      e.stopPropagation();
                      sendCreditReminder(c.id);
                    }}
                  >
                    <WhatsAppIcon size={20} />
                  </span>
                )}
              </span>
            </button>
          )}
        </GrowingList>
      </div>

      <button className="cart-bar add-product-bar" onClick={() => setAdding(true)}>
        <strong>+ {t('New client')}</strong>
      </button>

      {selected && <CustomerSheet customerId={selected.id} onClose={() => setSelected(null)} />}
      {oldDebts && <OldDebtsSheet clients={clients} onClose={() => setOldDebts(false)} />}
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
        <small>{t('you demand')}</small>
      </span>
    );
  if (balance < 0)
    return (
      <span className="balance client-demands">
        {formatMoney(-balance)}
        <small>{t('client demands')}</small>
      </span>
    );
  return <span className="balance">{t('Clear')}</span>;
}
