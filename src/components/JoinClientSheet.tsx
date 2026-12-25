import { useState } from 'react';
import { useQuery } from '@powersync/react';
import type { Customer } from '../db/schema';
import { joinClients } from '../customers/customerActions';
import { reportError } from '../lib/errorReports';
import { formatMoney } from '../lib/money';
import { useBusy } from '../lib/useBusy';
import { t } from '../i18n/i18n';

type Other = Customer & { balance: number };
type Props = { client: Customer; balance: number; onClose: () => void; onJoined: () => void };

const book = (balance: number) =>
  balance > 0 ? `${t('You demand')} ${formatMoney(balance)}` : balance < 0 ? `${t('Client demands')} ${formatMoney(-balance)}` : t('Clear');

// Owner only: the same person is in the app twice. Pick the other one; its
// sales, credit and payments come to this client, and it leaves the list.
export function JoinClientSheet({ client, balance, onClose, onJoined }: Props) {
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Other | null>(null);
  const [problem, setProblem] = useState(false);
  const saving = useBusy();
  const { data: clients } = useQuery<Other>(
    `SELECT c.*, COALESCE((SELECT SUM(amount) FROM credit_entries e WHERE e.customer_id = c.id), 0) AS balance
     FROM customers c WHERE c.joined_to IS NULL AND c.id <> ? ORDER BY c.name`,
    [client.id],
  );
  const plain = (text: string | null) => (text ?? '').trim().toLowerCase();
  const digits = (text: string | null) => (text ?? '').replace(/\D/g, '');
  const words = plain(search);
  // The very same name or phone first: most likely the one.
  const likely = (c: Other) => plain(c.name) === plain(client.name) || (digits(c.phone).length > 5 && digits(c.phone) === digits(client.phone));
  const shown = clients
    .filter((c) => plain(c.name).includes(words) || (digits(words).length > 2 && digits(c.phone).includes(digits(words))))
    .sort((a, b) => Number(likely(b)) - Number(likely(a)))
    .slice(0, 20);
  // As it is now: another phone may add to it while this is open.
  const other = picked && clients.find((c) => c.id === picked.id);

  const join = () =>
    saving.run(async () => {
      if (!other) return;
      try {
        await joinClients(other.id, client.id);
      } catch (error) {
        reportError(error, 'error', 'Join clients');
        setProblem(true);
        return;
      }
      onJoined();
    });

  return (
    <div className="sheet-backdrop top" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{t('Join two clients')}</h2>
          <button className="link-button" onClick={other ? () => setPicked(null) : onClose}>
            {other ? t('Back') : t('Close')}
          </button>
        </div>
        {problem && <p className="form-warning">{t('The change was not saved. Try again.')}</p>}
        {!other ? (
          <div className="client-picker">
            <p className="sheet-note">{t('Who is the same person as {name}?', { name: client.name ?? '' })}</p>
            <input type="search" placeholder={t('Search name or phone')} value={search} onChange={(e) => setSearch(e.target.value)} />
            {shown.length === 0 && <p className="sheet-note">{t('No client found.')}</p>}
            {shown.map((c) => (
              <button type="button" className="client-row" key={c.id} onClick={() => setPicked(c)}>
                <strong>{c.name}</strong>
                <span>{[c.phone, book(c.balance)].filter(Boolean).join(' · ')}</span>
              </button>
            ))}
          </div>
        ) : (
          <>
            {[{ ...client, balance }, other].map((c) => (
              <div className="history-row" key={c.id}>
                <span>
                  <strong>{c.name}</strong>
                  <small>{c.phone ?? t('No phone')}</small>
                </span>
                <span>{book(c.balance)}</span>
              </div>
            ))}
            <div className={balance + other.balance > 0 ? 'change-box in-words credit' : 'change-box in-words'}>
              <span>{t('Together')}</span>
              <strong>{book(balance + other.balance)}</strong>
            </div>
            {balance > 0 && balance === other.balance && (
              <p className="form-warning">{t('Both have the same amount. If one debt was written on both, put it right after joining.')}</p>
            )}
            <p className="sheet-note">
              {t('All sales, credit and payments of both go on one page, called {name}.', { name: client.name ?? '' })} <strong>{t("This can't be undone.")}</strong>
            </p>
            <button className="primary-button" disabled={saving.busy} onClick={join}>
              🔗 {t('Join them')}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
