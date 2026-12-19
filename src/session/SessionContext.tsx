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

  // The saved person, or the owner if nobody was saved (or they were removed).
  const staff = everyone.find((s) => s.id === staffId) ?? everyone.find((s) => s.role === 'owner') ?? null;
  setCurrentStaffId(staff?.id ?? null);

  function switchTo(id: string) {
    localStorage.setItem(STAFF_KEY, id);
    setStaffId(id);
  }

  return (
    <SessionContext.Provider value={{ staff, isOwner: staff?.role !== 'cashier', workerPhone, switchTo }}>
      {children}
    </SessionContext.Provider>
  );
}

export const useSession = () => useContext(SessionContext);
