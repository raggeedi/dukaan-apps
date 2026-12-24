import { getLang } from '../i18n/i18n';

// Somali names for months and weekdays. Phones' own date words don't
// reliably include Somali, so the app has its own.
const SO_MONTHS = [
  'Janaayo', 'Febraayo', 'Maarso', 'Abriil', 'Maajo', 'Juun',
  'Luuliyo', 'Ogosto', 'Sebtembar', 'Oktoobar', 'Nofembar', 'Diseembar',
];
const SO_MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Luu', 'Ogo', 'Seb', 'Okt', 'Nof', 'Dis'];
const SO_DAYS_SHORT = ['Axd', 'Isn', 'Tal', 'Arb', 'Kha', 'Jim', 'Sab']; // Sunday first, like getDay()
const so = () => getLang() === 'so';

// "Dec" / "Dis"
export const monthShort = (d: Date) =>
  so() ? SO_MONTHS_SHORT[d.getMonth()] : d.toLocaleDateString('en-GB', { month: 'short' });

// "December 2026" / "Diseembar 2026"
export const monthYear = (d: Date) =>
  so() ? `${SO_MONTHS[d.getMonth()]} ${d.getFullYear()}` : d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

// "15:24"
export const clock = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

// "Mon 15 Dec 2026" / "Isn 15 Dis 2026"
export const formatDayYear = (d: Date) =>
  so()
    ? `${formatDay(d)} ${d.getFullYear()}`
    : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

// SQLite's datetime('now') saves UTC time as "2026-12-15 12:24:05".
// This shows it in the phone's own time zone, e.g. "15 Dec, 15:24".
export function formatTime(sqliteTime: string | null): string {
  if (!sqliteTime) return '';
  // Times saved on the phone look like "2026-12-15 10:42:00" (UTC).
  // Times from the online database look like "2026-12-15 10:42:00.123Z".
  const date = new Date(sqliteTime.replace(' ', 'T').replace(/Z$/, '') + 'Z');
  if (so()) return `${date.getDate()} ${monthShort(date)}, ${clock(date)}`;
  return date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// The start of a report period, as the same UTC text SQLite saves, so it can
// be compared with created_at. Always compare with datetime(created_at), not
// created_at itself: sales that came from the online shop are saved as
// "2026-12-15T19:36:00.000Z" (with a T), and as plain text a T sorts after a
// space, so yesterday evening's online sales looked like they were "today".
// datetime() turns both kinds into the same "2026-12-15 19:36:00". daysBack = 0 means "since midnight today"
// (the phone's midnight, not UTC midnight).
export function periodStart(daysBack: number): string {
  const start = new Date();
  start.setHours(0, 0, 0, 0); // local midnight today
  start.setDate(start.getDate() - daysBack);
  return start.toISOString().slice(0, 19).replace('T', ' ');
}

// SQL that goes with datetime(created_at) >= start: only rows from the day
// before `start` or later. It changes nothing in the answer, but created_at
// itself (not datetime() of it) can use the index, so a phone with years of
// sales reads only the days it needs. Both kinds of time start with the day.
export function createdSince(start: string, column = 'created_at'): string {
  const day = new Date(`${start.slice(0, 10)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return `${column} >= '${day.toISOString().slice(0, 10)}'`;
}

// Changes at midnight (phone time). A report left open overnight uses it to
// start "Today" on the new day, instead of counting yesterday's sales too.
export const thisDay = () => dayStart(new Date()).getTime();

// Turns a time saved in the database into a JavaScript Date (see formatTime).
export function parseDbTime(sqliteTime: string): Date {
  return new Date(sqliteTime.replace(' ', 'T').replace(/Z$/, '') + 'Z');
}

// Midnight (the phone's own time) at the start of the given day, plus or
// minus some days. Used by the calendar: dayStart(d, 1) is the next midnight.
export function dayStart(day: Date, plusDays = 0): Date {
  const d = new Date(day);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + plusDays);
  return d;
}

// A Date as the same UTC text SQLite saves, so it can be compared with created_at.
export function toDbTime(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

// True when both dates are on the same calendar day.
export function sameDay(a: Date, b: Date): boolean {
  return a.toDateString() === b.toDateString();
}

// "Mon 15 Dec" / "Isn 15 Dis"
export function formatDay(day: Date): string {
  if (so()) return `${SO_DAYS_SHORT[day.getDay()]} ${day.getDate()} ${monthShort(day)}`;
  return day.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}
