import { DAYS, ALL_ROOMS, HOURS } from '../js/constants.js';
import { getWeekId, getWeekDateRange, getWeeksInMonth, formatWeekLabel } from '../js/utils.js';
import { addr, coords, blank, each, bounds } from './model.js';

export { getWeekId, getWeekDateRange, getWeeksInMonth, formatWeekLabel, DAYS, ALL_ROOMS };
export const pad = (n) => String(n).padStart(2, '0');
export const dateLabel = (d) => pad(d.getMonth() + 1) + '.' + pad(d.getDate());
export const monthKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1);
export function weekDays(id) {
  const { start } = getWeekDateRange(id);
  return DAYS.map((_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
}
export function weeklyBook(id, sample = false) {
  const dates = weekDays(id);
  const sheets = DAYS.map((day, index) => {
    const name = dateLabel(dates[index]) + ' (' + day.label + ')';
    const s = blank(name);
    s.rows = 27;
    s.cols = ALL_ROOMS.length + 1;
    s.widths[0] = 94;
    s.heights[0] = 40;
    ['시간', ...ALL_ROOMS].forEach((v, x) => {
      s.widths[x] = x === 0 ? 94 : v.length >= 6 ? 152 : 131;
      s.cells[addr(x, 0)] = {
        v,
        bold: true,
        fill: '#f1f5f9',
        color: '#334155',
        align: 'center',
        vertical: 'middle',
      };
    });
    for (let i = 0; i < 26; i++) {
      const v = HOURS[Math.floor(i / 2)].replace(':00', i % 2 ? ':30' : ':00');
      s.cells[addr(0, i + 1)] = {
        v,
        fill: '#f8fafc',
        align: 'center',
        vertical: 'middle',
        color: i % 2 ? '#64748b' : '#334155',
      };
      s.heights[i + 1] = 36;
    }
    return s;
  });
  const book = { week: id, title: '유스나루 ' + formatWeekLabel(id) + ' 시간표', sheets, index: 0 };
  if (sample) {
    const entries = [
      [1, 0, 3, '배드민턴', 0],
      [2, 2, 2, '바른 자세 요가', 1],
      [3, 0, 2, '피아노 기초 A', 2],
      [3, 2, 2, '피아노 기초 B', 2],
      [4, 3, 3, '통기타 교실', 3],
      [5, 0, 3, '창의 미술', 2],
      [6, 4, 2, '진로 탐색', 4],
      [7, 1, 3, '과학 실험', 3],
      [8, 5, 2, '기획 회의', 4],
      [9, 0, 2, '독서 교실', 2],
      [1, 6, 4, '하프타임', 0],
      [3, 6, 2, '피아노 중급', 2],
      [5, 8, 2, '그림책 교실', 3],
      [2, 10, 3, '스트레칭', 1],
      [4, 11, 4, '다힘 합주', 4],
      [6, 10, 2, '보드게임', 4],
      [7, 13, 3, '코딩 교실', 1],
      [1, 16, 4, '농구 교실', 0],
      [8, 17, 2, '나루지기', 4],
      [2, 5, 2, '필라테스', 1],
      [5, 5, 2, '도예 체험', 2],
      [7, 7, 4, '로봇 만들기', 3],
      [3, 12, 2, '앙상블 연습', 4],
      [5, 13, 4, '수채화 교실', 2],
      [1, 12, 3, '청소년 배구', 0],
    ];
    const fills = ['#d0ebde', '#e4def9', '#ffe6dd', '#fff2cc', '#d9eafa'];
    const inks = ['#146049', '#514190', '#8f4122', '#83520e', '#234f83'];
    sheets.forEach((s, i) =>
      entries.forEach(([x, y, h, v, color]) => {
        const k = addr(x, y + 1 + (i % 3));
        s.cells[k] = {
          v,
          fill: fills[color],
          color: inks[color],
          align: 'center',
          vertical: 'middle',
          wrap: true,
        };
        s.merges[k] = [1, h];
      }),
    );
  }
  return book;
}
export function isHeader(book, x, y) {
  return !!book.week && (x === 0 || y === 0);
}
// A weekly export is restored as a schedule only if its dates, dimensions
// and locked headers still match. Otherwise keep it as a general workbook.
export function restoreWeekly(sheets, subject) {
  const match = /^Open Schedule v2 (\d{4}-W(?:0[1-9]|[1-4]\d|5[0-3]))$/.exec(subject || '');
  if (!match || sheets.length !== 7) return null;
  const book = weeklyBook(match[1]);
  for (const [index, s] of sheets.entries()) {
    const target = book.sheets[index];
    if (s.name !== target.name) return null;
    for (const [k, c] of Object.entries(target.cells)) {
      if (s.cells[k]?.v !== c.v) return null;
    }
    for (const [key, c] of Object.entries(s.cells)) {
      const [x, y] = coords(key);
      if (x >= target.cols || y >= target.rows) return null;
      if (x && y) target.cells[key] = c;
    }
    for (const [key, span] of Object.entries(s.merges)) {
      const [x, y, r, b] = bounds(key, span);
      if (!x || !y || r >= target.cols || b >= target.rows) return null;
    }
    target.merges = s.merges;
    Object.assign(target.widths, s.widths);
    Object.assign(target.heights, s.heights);
  }
  return book;
}
// Only an unchanged monthly value has a dated activity list. Once a user
// edits the weekly slot, the weekly text becomes the source for booking.
export function linkedActivity(sheet, key) {
  const slot = sheet.slotActivities?.[key];
  if (slot && sheet.cells[key]?.v === slot.v) return slot;
}
export function weekPreview(book, read) {
  const entries = [],
    dates = weekDays(book.week);
  book.sheets.forEach((s, index) => {
    const covered = new Set();
    for (const [key, span] of Object.entries(s.merges))
      each(bounds(key, span), (k) => {
        if (k !== key) covered.add(k);
      });
    for (let y = 1; y < s.rows; y++)
      for (let x = 1; x < s.cols; x++) {
        const k = addr(x, y),
          c = s.cells[k];
        if (!c?.v || covered.has(k) || c.strike) continue;
        const [w, h] = s.merges[k] || [1, 1];
        const start = s.cells[addr(0, y)].v,
          end = s.cells[addr(0, y + h)]?.v || '22:00';
        const text = linkedActivity(s, k)?.summary ?? String(read(s, x, y) ?? '');
        if (!text.trim()) continue;
        entries.push([
          dateLabel(dates[index]) + ' ' + DAYS[index].label,
          start + ' – ' + end,
          ALL_ROOMS.slice(x - 1, x + w - 1).join(', '),
          text,
        ]);
      }
  });
  return entries;
}
export function fillFromReservations(id, rows) {
  const book = weeklyBook(id);
  for (const row of rows) {
    const i = DAYS.findIndex((d) => d.id === row.day),
      x = ALL_ROOMS.indexOf(row.room) + 1,
      y = HOURS.indexOf(row.hour) * 2 + 1;
    if (i < 0 || x < 1 || y < 1 || !row.title) continue;
    const s = book.sheets[i],
      k = addr(x, y);
    s.cells[k] = {
      v: String(row.title),
      fill: /^#[0-9a-f]{6}$/i.test(row.fill) ? row.fill : '#d9eafa',
      align: 'center',
      vertical: 'middle',
      wrap: true,
    };
    s.merges[k] = [1, 2];
  }
  return book;
}
export function monthWeeks(d) {
  return getWeeksInMonth(d.getFullYear(), d.getMonth()).map((id) => {
    const { start, end } = getWeekDateRange(id);
    return { id, label: formatWeekLabel(id), range: dateLabel(start) + ' – ' + dateLabel(end) };
  });
}
export function calendarDays(d) {
  const y = d.getFullYear(),
    m = d.getMonth(),
    offset = (new Date(y, m, 1).getDay() + 6) % 7;
  const length = Math.ceil((offset + new Date(y, m + 1, 0).getDate()) / 7) * 7;
  return Array.from({ length }, (_, i) => new Date(y, m, 1 + i - offset));
}
