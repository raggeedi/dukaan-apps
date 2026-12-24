import { useEffect, useState } from 'react';

// Keeping the app up to date.
//
// The app is saved on the phone or computer (a service worker keeps its files),
// so it opens without internet. The catch: an installed app can keep showing
// the old copy after a new version is online. So every build writes
// /version.json (never saved offline, see vite.config.ts), and the app asks
// for it now and then. When the version online is newer than this copy, a bar
// says so, and one tap loads the new version.

declare const __APP_VERSION__: string;
// This copy's version: when it was built, "18 Dec 09:44" (UTC).
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';
declare const __APP_BUILD__: string;
// The same as a number (milliseconds), to compare with the one online.
const BUILD = typeof __APP_BUILD__ === 'string' ? Number(__APP_BUILD__) : 0;

let registration: ServiceWorkerRegistration | undefined;
export function setRegistration(r: ServiceWorkerRegistration | undefined) {
  registration = r;
}

// The newest version online, or null with no internet (or in development).
async function onlineBuild(): Promise<number | null> {
  if (!navigator.onLine || !BUILD) return null;
  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const json = (await res.json()) as { build?: number };
    return typeof json.build === 'number' ? json.build : null;
  } catch {
    return null;
  }
}

// True when a newer version is online. Asked when the app opens, when it
// comes back on screen, and every 15 minutes.
export function useNewVersion() {
  const [newer, setNewer] = useState(false);
  useEffect(() => {
    let stop = false;
    const check = async () => {
      const online = await onlineBuild();
      if (!stop && online !== null && online > BUILD) setNewer(true);
    };
    void check();
    const onShow = () => document.visibilityState === 'visible' && void check();
    document.addEventListener('visibilitychange', onShow);
    const timer = setInterval(check, 15 * 60_000);
    return () => {
      stop = true;
      document.removeEventListener('visibilitychange', onShow);
      clearInterval(timer);
    };
  }, []);
  return newer;
}

// The new version has installed itself, and the page must reload to use it.
// Not while someone is busy: a reload closes the checkout or the product form
// and loses what was typed. So wait until nothing is open on top of the screen,
// no box has something typed in it, and nobody has touched it for a while.
const QUIET_MS = 30_000;
let lastTouch = 0;
const busy = () =>
  Date.now() - lastTouch < QUIET_MS ||
  !!document.querySelector('.sheet-backdrop, .scanner') ||
  [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input:not([type=search], [type=checkbox], [type=radio], [type=file]), textarea')].some((box) => box.value !== '');
let waiting = false;
export function reloadWhenQuiet() {
  if (waiting) return;
  waiting = true;
  const touched = () => (lastTouch = Date.now());
  touched();
  for (const event of ['pointerdown', 'keydown', 'input']) window.addEventListener(event, touched, { capture: true, passive: true });
  setInterval(() => {
    if (!busy()) location.reload();
  }, 2_000);
}

// Loads the newest version: forgets the saved copy of the app's files and
// opens it fresh from the internet. Only the app's files are forgotten; the
// shop's data (products, sales, credit) is kept in its own database.
export async function updateNow() {
  if (!navigator.onLine) return false;
  try {
    const all = (await navigator.serviceWorker?.getRegistrations?.()) ?? (registration ? [registration] : []);
    await Promise.all(all.map((r) => r.unregister()));
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // Still reload: the server sends the new files anyway.
  }
  location.reload();
  return true;
}

// "Check for update" on More: 'newest' when this copy is the newest,
// 'offline' with no internet, otherwise it loads the new version.
export async function checkForUpdate(): Promise<'newest' | 'offline' | 'updating'> {
  const online = await onlineBuild();
  if (online === null) return 'offline';
  if (online <= BUILD) return 'newest';
  await updateNow();
  return 'updating';
}
