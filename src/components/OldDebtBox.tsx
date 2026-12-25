import { useState } from 'react';
import { formatMoney, fromMinor, moneyInputMode, toMinor, typedMoney } from '../lib/money';
import { setOldDebt } from '../customers/customerActions';
import { useBusy } from '../lib/useBusy';
import { t } from '../i18n/i18n';

// On a client's page (owner only): what they owed before the shop used the
// app. Typing the right amount adds it, or fixes one written wrong.
export function OldDebtBox({ customerId, oldDebt }: { customerId: string; oldDebt: number }) {
  const [typed, setTyped] = useState<string | null>(null); // null = closed
  const saving = useBusy();
  const value = toMinor(typed ?? '');

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!typed || value === oldDebt) return;
    await saving.run(async () => {
      await setOldDebt(customerId, value);
      setTyped(null);
    });
  }

  if (typed === null)
    return (
      <div className="history-row old-debt-row">
        <span>
          <strong>📒 {t('Old debt')}</strong>
        </span>
        {oldDebt !== 0 && <span className="amount">{formatMoney(oldDebt)}</span>}
        <button className="edit-pill" onClick={() => setTyped(oldDebt ? fromMinor(oldDebt) : '')}>
          {oldDebt !== 0 ? `✏️ ${t('Change')}` : `+ ${t('Add an old debt')}`}
        </button>
      </div>
    );

  return (
    <form onSubmit={save}>
      <h3>📒 {t('Old debt')}</h3>
      <p className="sheet-note">{t('What you demanded before you used this app, from your paper book. Type 0 to take it away.')}</p>
      <div className="count-row" style={{ marginTop: 10 }}>
        <input
          aria-label={t('Old debt')}
          inputMode={moneyInputMode()}
          placeholder="0"
          value={typed}
          onChange={(e) => setTyped(typedMoney(e.target.value))}
          autoFocus
        />
        <button className="secondary-button" type="submit" disabled={typed === '' || value === oldDebt || saving.busy}>
          {t('Save')}
        </button>
      </div>
      <button type="button" className="link-button" onClick={() => setTyped(null)}>
        {t('Cancel')}
      </button>
    </form>
  );
}
