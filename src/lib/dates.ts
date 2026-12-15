// SQLite's datetime('now') saves UTC time as "2026-12-15 12:24:05".
// This shows it in the phone's own time zone, e.g. "15 Dec, 15:24".
export function formatTime(sqliteTime: string | null): string {
  if (!sqliteTime) return '';
  const date = new Date(sqliteTime.replace(' ', 'T') + 'Z');
  return date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}
