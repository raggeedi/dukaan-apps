import { useState } from 'react';
import { staffName } from '../lib/staffName';
import { useQuery } from '@powersync/react';
import type { Staff } from '../db/schema';
import { pinMatches } from '../lib/pin';
import { useSession } from '../session/SessionContext';
import { t } from '../i18n/i18n';

// A PIN is only 4 to 6 numbers: after 5 wrong tries, wait a minute before
// the next one, so nobody can try them all. Kept on the phone, so closing the
// sheet or reloading doesn't reset it.
const TRIES_KEY = 'dukaan.pinTries';
const MAX_TRIES = 5;
const WAIT_MS = 60_000;
type Tries = { count: number; until: number };
const readTries = (): Tries => {
  try {
    return { count: 0, until: 0, ...JSON.parse(localStorage.getItem(TRIES_KEY) ?? '{}') };
  } catch {
    return { count: 0, until: 0 };
  }
};
const saveTries = (tries: Tries) => localStorage.setItem(TRIES_KEY, JSON.stringify(tries));

// Pick who is using the app, then type their PIN (if they have one).
export function SwitchUserSheet({ onClose }: { onClose: () => void }) {
  const { staff: current, switchTo } = useSession();
  const { data: everyone } = useQuery<Staff>('SELECT * FROM staff WHERE removed_at IS NULL ORDER BY role DESC, name');
  const [chosen, setChosen] = useState<Staff | null>(null);
  const [pin, setPin] = useState('');
  const [wrong, setWrong] = useState(false);
  const [waitSeconds, setWaitSeconds] = useState(0);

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
    const tries = readTries();
    if (tries.until > Date.now()) {
      setWaitSeconds(Math.ceil((tries.until - Date.now()) / 1000));
      setPin('');
      return;
    }
    setWaitSeconds(0);
    const ok = await pinMatches(pin, chosen.id, chosen.pin_hash);
    if (ok) saveTries({ count: 0, until: 0 });
    else {
      const count = tries.count + 1;
      saveTries(count >= MAX_TRIES ? { count: 0, until: Date.now() + WAIT_MS } : { count, until: 0 });
      if (count >= MAX_TRIES) setWaitSeconds(WAIT_MS / 1000);
    }
    if (ok) {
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

        {!chosen && (
          <div className="client-picker">
            {everyone.map((person) => (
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
          </div>
        )}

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
            {waitSeconds > 0 ? (
              <p className="error-text">{t('Too many wrong PINs. Wait {n} seconds, then try again.', { n: waitSeconds })}</p>
            ) : (
              wrong && <p className="error-text">{t('Wrong PIN. Try again.')}</p>
            )}
            <button className="primary-button" type="submit" disabled={pin.length < 4}>
              {t('Unlock')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
