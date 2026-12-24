import { useSyncExternalStore } from 'react';
import { SO } from './so';

// The app's languages. English is written straight in the code; the Somali
// words are in so.ts, one line per English sentence.
// Each phone remembers its own choice (More → Language), so the owner can
// use Somali while a cashier's phone stays in English, or the other way.
export type Lang = 'en' | 'so';
export const LANGUAGES: { id: Lang; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'so', label: 'Soomaali' },
];

const LANG_KEY = 'dukaan.lang';
let lang: Lang = localStorage.getItem(LANG_KEY) === 'so' ? 'so' : 'en';
document.documentElement.lang = lang;

const listeners = new Set<() => void>();

export const getLang = () => lang;

export function setLang(next: Lang) {
  lang = next;
  localStorage.setItem(LANG_KEY, next);
  document.documentElement.lang = next;
  listeners.forEach((redraw) => redraw());
}

// Used once in App.tsx: when the language changes the whole app redraws.
export function useLang() {
  return useSyncExternalStore(
    (redraw) => {
      listeners.add(redraw);
      return () => listeners.delete(redraw);
    },
    getLang,
  );
}

// Every English sentence the app shows. TypeScript checks that each one
// passed to t() has a Somali line in so.ts, so none can be forgotten.
export type Text = keyof typeof SO;

// t('Sales today') → "Iibka maanta" in Somali, "Sales today" in English.
// {name}-style gaps are filled from vars: t('Added {name}', { name: 'Bread' }).
type Vars = Record<string, string | number | null | undefined>;
export function t(text: Text, vars?: Vars): string {
  const words: string = lang === 'so' ? SO[text] : text;
  if (!vars) return words;
  return words.replace(/\{(\w+)\}/g, (gap, key) => (key in vars ? String(vars[key] ?? '') : gap));
}

// "1 item" / "3 items": pick the one or many sentence by the number.
export function tn(n: number, one: Text, many: Text, vars?: Vars) {
  return t(n === 1 ? one : many, { n, ...vars });
}

// Words that come from the database (categories, payment methods) are saved
// in English; show them in the phone's language when we know them.
export function tWord(word: string): string {
  return lang === 'so' && word in SO ? SO[word as Text] : word;
}

// Error messages from the online login (Supabase) come in English.
// The common ones are put in Somali; others are shown as they are.
const LOGIN_ERRORS: Record<string, Text> = {
  'Invalid login credentials': 'Wrong email or password.',
  'Email not confirmed': 'Open the email we sent you and tap the link first.',
  'User already registered': 'This email already has an account. Log in instead.',
  'Password should be at least 6 characters.': 'The password must have 6 or more letters or numbers.',
  'Email rate limit exceeded': 'Too many emails were sent. Wait a few minutes, then try again.',
};
export function errorText(message: string): string {
  const known = LOGIN_ERRORS[message];
  if (known) return t(known);
  // Logging in says "Failed to fetch", and saving the shop "TypeError: Failed to
  // fetch". (iPhone: "Load failed", Firefox: "NetworkError when ...".)
  if (/failed to fetch|load failed|networkerror/i.test(message)) return t('No internet. Try again when you are online.');
  if (/invalid format|valid email/i.test(message)) return t('Check the email address: it looks wrong.');
  if (/only request this after|rate limit/i.test(message)) return t('Too many tries. Wait a minute, then try again.');
  return message;
}
