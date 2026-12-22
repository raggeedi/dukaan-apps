import type { Row } from './receipt';

// Receipt rows → the bytes a small thermal receipt printer understands
// (ESC/POS, the language almost every 58 mm and 80 mm printer speaks).
// These printers only know plain letters, so ½, × and emojis are written
// with plain ones (see plain()).

// Letters on one line: 32 on 58 mm paper, 48 on 80 mm.
export const lineWidth = (paper: 58 | 80) => (paper === 80 ? 48 : 32);

const FRACTIONS: [RegExp, string][] = [
  [/(\d)½/g, '$1 1/2'], [/(\d)¼/g, '$1 1/4'], [/(\d)¾/g, '$1 3/4'],
  [/½/g, '1/2'], [/¼/g, '1/4'], [/¾/g, '3/4'],
];

// "Bariis 1½ kg × 2 🙏" → "Bariis 1 1/2 kg x 2": only letters a printer has.
export function plain(text: string): string {
  let s = text;
  for (const [re, to] of FRACTIONS) s = s.replace(re, to);
  s = s
    .replace(/[×✕]/g, 'x')
    .replace(/[‘’ʼ`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[·•]/g, '-')
    .replace(/[–—−]/g, '-')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, ''); // é → e
  // Anything else outside plain letters (emojis, flags) is left out.
  // (Spaces at the start stay: they indent the price under an item.)
  return s.replace(/[^\x20-\x7e]/g, '').replace(/(\S) {2,}(?=\S)/g, '$1 ').trimEnd();
}

// Breaks a long line into lines of at most `width` letters, at spaces.
export function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (!line) line = word;
    else if (line.length + 1 + word.length <= width) line += ' ' + word;
    else {
      out.push(line);
      line = word;
    }
    while (line.length > width) {
      out.push(line.slice(0, width));
      line = line.slice(width);
    }
  }
  if (line || out.length === 0) out.push(line);
  return out;
}

// "Total ............ $36.90": left text, right text at the end of the line.
export function pairLine(left: string, right: string, width: number): string[] {
  const l = plain(left);
  const r = plain(right);
  if (l.length + 1 + r.length <= width) return [l + ' '.repeat(width - l.length - r.length) + r];
  // Too long for one line: the left part on its own line(s), the amount below.
  return [...wrap(l, width), ' '.repeat(Math.max(0, width - r.length)) + r];
}

// The receipt as plain text lines (also used by tests to check the layout).
export function receiptLines(rows: Row[], paper: 58 | 80): string[] {
  const width = lineWidth(paper);
  const out: string[] = [];
  for (const row of rows) {
    if (row.kind === 'rule') out.push('-'.repeat(width));
    else if (row.kind === 'pair') out.push(...pairLine(row.left, row.right, width));
    else if (row.kind === 'text') out.push(...wrap(plain(row.text), width));
    else {
      // The title is printed twice as big: half as many letters fit.
      const w = row.kind === 'title' ? Math.floor(width / 2) : width;
      out.push(...wrap(plain(row.kind === 'title' ? row.text.toUpperCase() : row.text), w).map((l) => center(l, w)));
    }
  }
  return out;
}

const center = (text: string, width: number) => ' '.repeat(Math.max(0, Math.floor((width - text.length) / 2))) + text;

const ESC = 0x1b;
const GS = 0x1d;
const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0) & 0x7f);

// The bytes to send to the printer: start, each row, feed the paper out, cut.
export function escPos(rows: Row[], paper: 58 | 80): Uint8Array {
  const width = lineWidth(paper);
  const bytes: number[] = [ESC, 0x40]; // start fresh
  const line = (text: string) => bytes.push(...ascii(text), 0x0a);
  for (const row of rows) {
    if (row.kind === 'title') {
      bytes.push(ESC, 0x61, 1, GS, 0x21, 0x11, ESC, 0x45, 1); // centre, double size, bold
      for (const l of wrap(plain(row.text.toUpperCase()), Math.floor(width / 2))) line(l);
      bytes.push(GS, 0x21, 0, ESC, 0x45, 0, ESC, 0x61, 0);
    } else if (row.kind === 'center') {
      bytes.push(ESC, 0x61, 1);
      for (const l of wrap(plain(row.text), width)) line(l);
      bytes.push(ESC, 0x61, 0);
    } else if (row.kind === 'rule') {
      line('-'.repeat(width));
    } else if (row.kind === 'text') {
      if (row.bold) bytes.push(ESC, 0x45, 1);
      for (const l of wrap(plain(row.text), width)) line(l);
      if (row.bold) bytes.push(ESC, 0x45, 0);
    } else {
      if (row.bold) bytes.push(ESC, 0x45, 1);
      for (const l of pairLine(row.left, row.right, width)) line(l);
      if (row.bold) bytes.push(ESC, 0x45, 0);
    }
  }
  bytes.push(ESC, 0x64, 4); // feed 4 lines so the receipt can be torn off
  bytes.push(GS, 0x56, 1); // cut (printers without a cutter ignore it)
  return new Uint8Array(bytes);
}
