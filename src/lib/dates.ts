// SQLite's datetime('now') saves UTC time as "2026-12-15 12:24:05".
// This shows it in the phone's own time zone, e.g. "15 Dec, 15:24".
export function formatTime(sqliteTime: string | null): string {
  if (!sqliteTime) return '';
  // Times saved on the phone look like "2026-12-15 10:42:00" (UTC).
  // Times from the online database look like "2026-12-15 10:42:00.123Z".
  const date = new Date(sqliteTime.replace(' ', 'T').replace(/Z$/, '') + 'Z');
  return date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// The start of a report period, as the same UTC text SQLite saves, so it can
// be compared with created_at. daysBack = 0 means "since midnight today"
// (the phone's midnight, not UTC midnight).
export function periodStart(daysBack: number): string {
  const start = new Date();
  start.setHours(0, 0, 0, 0); // local midnight today
  start.setDate(start.getDate() - daysBack);
  return start.toISOString().slice(0, 19).replace('T', ' ');
}
