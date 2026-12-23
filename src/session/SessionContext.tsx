import { createContext, useContext, useState, type ReactNode } from 'react';
import { useQuery } from '@powersync/react';
import type { Staff } from '../db/schema';
import { onlineRole, onlineUserId, setCurrentStaffId } from '../db/database';

// "Who is using the app right now" (the owner or a cashier), shared with
// every screen through React context, so any screen can call useSession().

const STAFF_KEY = 'dukaan.staffId'; // remembered on this device

type Session = {
  staff: Staff | null;
  isOwner: boolean;
  // True on a worker's own phone (logged in online as a cashier): they can't
  // switch to the owner there, so "Switch user" is hidden.
  workerPhone: boolean;
  switchTo: (staffId: string) => void;
};

const SessionContext = createContext<Session>({ staff: null, isOwner: true, workerPhone: false, switchTo: () => {} });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [staffId, setStaffId] = useState(() => localStorage.getItem(STAFF_KEY) ?? '');
  const { data: everyone } = useQuery<Staff>('SELECT * FROM staff WHERE removed_at IS NULL ORDER BY role DESC, name');

  // The person this phone was left on was removed by the owner (on another phone).
  const { data: gone } = useQuery<{ id: string }>("SELECT id FROM staff WHERE id = ? AND removed_at IS NOT NULL AND role <> 'owner'", [staffId]);

  // A worker logged in on their own phone is always themselves, as a cashier.
  const workerPhone = onlineRole() === 'cashier';
  if (workerPhone) {
    const me = everyone.find((s) => s.user_id && s.user_id === onlineUserId()) ?? null;
    setCurrentStaffId(me?.id ?? null);
    return (
      <SessionContext.Provider value={{ staff: me, isOwner: false, workerPhone, switchTo: () => {} }}>
        {children}
      </SessionContext.Provider>
    );
  }

  // The saved person, or the owner if nobody was saved. When the saved cashier
  // was removed, the phone must not turn into the owner's by itself: if the
  // owner has a PIN, nobody is chosen (no profit, no settings) until someone
  // picks a name under More → Switch user.
  const owner = everyone.find((s) => s.role === 'owner') ?? null;
  const locked = gone.length > 0 && !!owner?.pin_hash;
  const staff = everyone.find((s) => s.id === staffId) ?? (locked ? null : owner);
  setCurrentStaffId(staff?.id ?? null);

  function switchTo(id: string) {
    localStorage.setItem(STAFF_KEY, id);
    setStaffId(id);
  }

  return (
    <SessionContext.Provider value={{ staff, isOwner: !locked && staff?.role !== 'cashier', workerPhone, switchTo }}>
      {children}
    </SessionContext.Provider>
  );
}

export const useSession = () => useContext(SessionContext);
