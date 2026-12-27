import { matchKnownTeam, normalizeHexColor } from '../js/sheet-parser.js';
import { coords, setCell } from './model.js';

// These are the existing timetable colours. Only the original department
// colours carry department information in the monthly sheet parser.
const teams = {
  dahim: '#0066cc',
  story: '#00ff00',
  mascot: '#ff00ff',
  halftime: '#f6b26b',
  narujigi: '#cfe2f3',
  ynbc: '#d5e4ff',
  'ynbc-univ': '#c9e5fb',
  mulyuol: '#c6efe7',
};
const categories = [
  [/방과후아카데미|방카/, '#ffcc00'],
  [/행복동행학교/, '#ffb7d5'],
  [/배드민턴|농구|축구|배구|탁구|체육|풋살/, '#b6d7a8'],
  [/요가|필라테스|스트레칭|발레|댄스/, '#d9d2e9'],
  [/피아노|바이올린|기타교실|보컬|합주|음악/, '#ffe6dd'],
  [/미술|그림|도예|공예|만들기/, '#fff2cc'],
  [/진로|코딩|로봇/, '#c9daf8'],
  [/회의|간담회|워크숍/, '#d6edf8'],
];
const other = [
  '#cbebe0',
  '#ffe3d3',
  '#dce5ff',
  '#f8dff0',
  '#d3eff6',
  '#fce9bc',
  '#ede0f7',
  '#dbefca',
  '#ffd9db',
  '#cae8fc',
  '#e8ebba',
  '#dcd6fc',
];

export function activityKey(value) {
  const text = String(value ?? '').trim();
  if (!text || /^[=+\-@]/.test(text) || !/\p{L}/u.test(text)) return '';
  const name = text
    .normalize('NFC')
    .toLowerCase()
    .replace(/\([^()]*\)/g, '')
    .replace(/\d{1,2}\s*(?:[/.]|월)\s*\d{1,2}\s*(?:일|\.)?/g, '')
    .replace(/(?:[1-5]\s*[·,]\s*)*[1-5]\s*주(?:차)?|매주\s*[월화수목금토일]?(?:요일)?/g, '')
    .replace(/\d{1,2}(?::\d\d)?\s*시?\s*[~-]\s*\d{1,2}(?::\d\d)?\s*시?/g, '')
    .replace(/\s+/g, '');
  return /\p{L}/u.test(name) && !/^[월화수목금토일](요일)?$|^\d+(주차|교시|회차|차시|회|호|반)$/.test(name)
    ? name
    : '';
}

export function activityColor(value, palette) {
  const key = activityKey(value);
  if (!key) return '';
  if (palette?.has(key)) return palette.get(key);
  const known = teams[matchKnownTeam(key).teamId];
  if (known) return known;
  for (const [pattern, fill] of categories) if (pattern.test(key)) return fill;
  let code = 0;
  for (const c of key) code = (Math.imul(code, 31) + c.codePointAt(0)) >>> 0;
  return other[code % other.length];
}

// Reuse the most frequent explicit colour for the same activity. Read only
// the open timetable and its autocomplete reference, never other accounts.
function paletteFor(sheets) {
  const counts = new Map(),
    palette = new Map();
  for (const s of sheets) {
    if (!s) continue;
    for (const c of Object.values(s.cells)) {
      if (!c.v || c.autoFill || c.strike || !c.fill) continue;
      const fill = normalizeHexColor(c.fill),
        key = activityKey(c.v);
      if (!fill || !key) continue;
      if (!counts.has(key)) counts.set(key, new Map());
      const row = counts.get(key);
      row.set(fill, (row.get(fill) || 0) + 1);
      if (!palette.has(key) || row.get(fill) > row.get(palette.get(key))) palette.set(key, fill);
    }
  }
  return palette;
}

export function clearAutomaticFill(c) {
  if (c.autoFill) {
    delete c.fill;
    delete c.autoFill;
  }
  if (c.autoInk) {
    delete c.color;
    delete c.autoInk;
  }
  return c;
}

export function colorEdits(book, previous, locations, reference) {
  if (!book.week && !book.monthId) return;
  const s = book.sheets[book.index];
  let palette;
  for (const [key, c] of Object.entries(s.cells)) {
    if (previous[key]?.v === c.v) continue;
    const [x, y] = coords(key);
    if (book.week ? !x || !y : !locations?.has(key)) continue;
    if (!c.autoFill && c.fill && c.fill.toLowerCase() !== '#ffffff') continue;
    const next = clearAutomaticFill({ ...c });
    if (activityKey(c.v)) {
      palette ??= paletteFor([...book.sheets, reference?.()]);
      next.fill = activityColor(c.v, palette);
      next.autoFill = true;
      const [r, g, b] = next.fill
        .slice(1)
        .match(/../g)
        .map((n) => parseInt(n, 16));
      if ((!next.color || next.color === '#000000') && 0.299 * r + 0.587 * g + 0.114 * b < 135) {
        next.color = '#ffffff';
        next.autoInk = true;
      }
    }
    setCell(s, key, next);
  }
}
