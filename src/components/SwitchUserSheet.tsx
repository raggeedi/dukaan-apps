import { useState } from 'react';
import { staffName } from '../lib/staffName';
import { useQuery } from '@powersync/react';
import type { Staff } from '../db/schema';
import { pinMatches } from '../lib/pin';
import { useSession } from '../session/SessionContext';
import { t } from '../i18n/i18n';

// Pick who is using the app, then type their PIN (if they have one).
export function SwitchUserSheet({ onClose }: { onClose: () => void }) {
  const { staff: current, switchTo } = useSession();
  const { data: everyone } = useQuery<Staff>('SELECT * FROM staff WHERE removed_at IS NULL ORDER BY role DESC, name');
  const [chosen, setChosen] = useState<Staff | null>(null);
  const [pin, setPin] = useState('');
  const [wrong, setWrong] = useState(false);

  async function choose(person: Staff) {
    if (!person.pin_hash) {
      switchTo(person.id); // No PIN: switch straight away.
      onClose();
      return;
    }
    setChosen(person);
    setPin('');
    setWrong(false);
  }

  async function checkPin() {
    if (!chosen) return;
    if (await pinMatches(pin, chosen.id, chosen.pin_hash)) {
      switchTo(chosen.id);
      onClose();
    } else {
      setWrong(true);
      setPin('');
    }
  }

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-header">
          <h2>{chosen ? t('PIN for {name}', { name: chosen.name ?? '' }) : t('Who is using the app?')}</h2>
          <button className="link-button" onClick={chosen ? () => setChosen(null) : onClose}>
            {chosen ? t('Back') : t('Close')}
          </button>
        </div>

        {!chosen &&
          everyone.map((person) => (
            <button
              key={person.id}
              className={person.id === current?.id ? 'client-row selected' : 'client-row'}
              onClick={() => choose(person)}
            >
              <strong>
                {staffName(person.name)} {person.pin_hash ? '🔒' : ''}
              </strong>
              <span>{person.role === 'owner' ? t('Owner') : t('Cashier')}</span>
            </button>
          ))}

        {chosen && (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              checkPin();
            }}
          >
            <input
              className="pin-input"
              type="password"
              inputMode="numeric"
              maxLength={6}
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
            />
            {wrong && <p className="error-text">{t('Wrong PIN. Try again.')}</p>}
            <button className="primary-button" type="submit" disabled={pin.length < 4}>
              {t('Unlock')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
