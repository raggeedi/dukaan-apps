// Error reports from real phones.
//
// When something goes wrong in a shop (a screen crashes, the app can't start,
// Supabase refuses a change, or any other error nobody caught), the phone
// writes it down here and sends it to our own Supabase when it has internet.
// The MarketPro admin sees them on the admin page → Problems from phones.
//
// It works offline: reports wait on the phone (at most 30) and go up later.
// The same error twice is sent once, with how many times it happened.
// Nothing personal is sent: the error text, app version, screen address,
// browser, and the online shop's id (see report_app_error in
// supabase/migrations/20270106000000_error_reports.sql).
import { supabase } from '../sync/supabase';
import { APP_VERSION } from './appUpdate';
import { isOnlineShop, shopId } from '../db/database';

export type ErrorKind = 'crash' | 'start' | 'sync' | 'error';

type Report = {
  kind: ErrorKind;
  message: string;
  stack: string;
  page: string;
  at: string; // phone time, ISO
  times: number;
  shop: string | null;
};

const QUEUE_KEY = 'dukaan.errorReports';
const MAX_WAITING = 30;

// Errors that are not ours (browser extensions, a cancelled image load) or
// that tell us nothing (the browser hides errors from other sites as "Script error.").
const IGNORE = [
  /^Script error\.?$/i,
  /ResizeObserver loop/i,
  /chrome-extension:|moz-extension:|safari-extension:/i,
  /^AbortError/i,
  /The user aborted a request/i,
];

function waiting(): Report[] {
  try {
    const list = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function save(list: Report[]) {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(list.slice(-MAX_WAITING)));
  } catch {
    // Storage full: the report is lost, the app carries on.
  }
}

// Turns anything thrown (an Error, a Supabase error object, a string) into text.
export function describeError(error: unknown): { message: string; stack: string } {
  if (error instanceof Error) {
    return { message: `${error.name && error.name !== 'Error' ? `${error.name}: ` : ''}${error.message}`, stack: error.stack ?? '' };
  }
  if (error && typeof error === 'object') {
    const e = error as { message?: unknown; details?: unknown; code?: unknown; hint?: unknown };
    const parts = [e.message, e.details, e.hint, e.code && `(code ${e.code})`].filter(Boolean).map(String);
    if (parts.length) return { message: parts.join(' '), stack: '' };
    try {
      return { message: JSON.stringify(error).slice(0, 1000), stack: '' };
    } catch {
      return { message: String(error), stack: '' };
    }
  }
  return { message: String(error), stack: '' };
}

// Writes an error down and tries to send it. Never throws.
export function reportError(error: unknown, kind: ErrorKind = 'error', where = '') {
  try {
    const { message: raw, stack } = describeError(error);
    const message = (where ? `${where}: ${raw}` : raw).trim();
    if (!message || IGNORE.some((re) => re.test(raw))) return;
    const list = waiting();
    const same = list.find((r) => r.message === message && r.kind === kind);
    if (same) {
      same.times += 1;
      same.at = new Date().toISOString();
    } else {
      list.push({
        kind,
        message: message.slice(0, 1000),
        stack: stack.slice(0, 4000),
        page: location.pathname + (location.hash.startsWith('#admin') ? '#admin' : ''),
        at: new Date().toISOString(),
        times: 1,
        shop: isOnlineShop() ? shopId() : null,
      });
    }
    save(list);
    void sendWaiting();
  } catch {
    // Reporting must never break the app.
  }
}

let sending = false;

// Sends every waiting report. Called after each new report, when the app
// opens, and when the phone gets internet back.
export async function sendWaiting() {
  if (sending || !supabase || (typeof navigator !== 'undefined' && navigator.onLine === false)) return;
  sending = true;
  try {
    for (const r of waiting()) {
      const { error } = await supabase.rpc('report_app_error', {
        p_kind: r.kind,
        p_message: r.message,
        p_stack: r.stack,
        p_app_version: APP_VERSION,
        p_page: r.page,
        p_user_agent: navigator.userAgent,
        p_shop_id: r.shop,
        p_happened_at: r.at,
        p_times: r.times,
      });
      // No internet, or the database doesn't have the function yet: keep it for later.
      if (error) break;
      save(waiting().filter((w) => !(w.message === r.message && w.kind === r.kind && w.at === r.at)));
    }
  } catch {
    // Try again next time.
  } finally {
    sending = false;
  }
}

// Catches every error nobody else caught. Call once when the app opens.
export function startErrorReports() {
  window.addEventListener('error', (event) => {
    // A file that failed to load (an <img>) has no error object: skip it.
    if (event.error || event.message) reportError(event.error ?? event.message, 'error');
  });
  window.addEventListener('unhandledrejection', (event) => reportError(event.reason, 'error', 'Unhandled'));
  window.addEventListener('online', () => void sendWaiting());
  void sendWaiting();
}

// For tests.
export const waitingReports = waiting;
