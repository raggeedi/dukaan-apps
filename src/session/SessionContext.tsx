import { createContext, useContext, useState, type ReactNode } from 'react';
import { useQuery } from '@powersync/react';
import type { Staff } from '../db/schema';

// "Who is using the app right now" (the owner or a cashier), shared with
// every screen through React context, so any screen can call useSession().

const STAFF_KEY = 'dukaan.staffId'; // remembered on this device

type Session = {
  staff: Staff | null;
  isOwner: boolean;
  switchTo: (staffId: string) => void;
};

const SessionContext = createContext<Session>({ staff: null, isOwner: true, switchTo: () => {} });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [staffId, setStaffId] = useState(() => localStorage.getItem(STAFF_KEY) ?? '');
  const { data: everyone } = useQuery<Staff>('SELECT * FROM staff ORDER BY role DESC, name');

  // The saved person, or the owner if nobody was saved (or they were removed).
  const staff = everyone.find((s) => s.id === staffId) ?? everyone.find((s) => s.role === 'owner') ?? null;

  function switchTo(id: string) {
    localStorage.setItem(STAFF_KEY, id);
    setStaffId(id);
  }

  return (
    <SessionContext.Provider value={{ staff, isOwner: staff?.role !== 'cashier', switchTo }}>
      {children}
    </SessionContext.Provider>
  );
}

export const useSession = () => useContext(SessionContext);
