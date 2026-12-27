import { extractTimeRange } from '../js/sheet-parser.js';
import { activityKey } from './activity.js';
import { addr, bounds, each, mergeKeys } from './model.js';
import { ALL_ROOMS, linkedActivity } from './schedule.js';

function slot(book, locations, x, y) {
  if (book.week) {
    const start = book.sheets[book.index].cells[addr(0, y)]?.v;
    if (!x || !y || !start || !ALL_ROOMS[x - 1]) return;
    return { room: ALL_ROOMS[x - 1], hour: start.slice(0, 2) + ':00', start };
  }
  if (book.monthId) {
    const pos = locations?.get(addr(x, y));
    if (!pos) return;
    // The imported template has one merged time label for two rows.
    const half = locations.get(addr(x, y - 1))?.hour === pos.hour;
    return { ...pos, start: half ? pos.hour.replace(':00', ':30') : pos.hour };
  }
}

export function interval(book, locations, [x, y, , bottom]) {
  const first = slot(book, locations, x, y),
    last = slot(book, locations, x, bottom);
  if (!first || !last || first.dayId !== last.dayId || first.room !== last.room) return;
  const next = slot(book, locations, x, bottom + 1);
  const end =
    next?.hour === last.hour ? next.start : String(parseInt(last.hour, 10) + 1).padStart(2, '0') + ':00';
  return { start: first.start, end, room: first.room, label: first.start + ' – ' + end };
}

// A single activity extends down the time axis. Multiple source cells,
// series, formulas and Ctrl/Command drags retain spreadsheet fill semantics.
export function planBookingDrag(book, locations, { from, target, vertical }) {
  const [x, y, right, bottom] = from;
  if (!vertical || x !== right || target[1] !== bottom + 1) return;
  const s = book.sheets[book.index],
    key = addr(x, y),
    c = s.cells[key];
  const [w, h] = s.merges[key] || [1, 1];
  const start = slot(book, locations, x, y);
  if (!start || w !== 1 || y + h - 1 !== bottom || !activityKey(c?.v)) return;
  if (c.strike) throw Error('취소선을 해제한 뒤 시간을 늘려 주세요.');
  const rect = [x, y, x, target[3]];
  if (target[0] !== x || target[2] !== x || target[3] < target[1] || target[3] >= s.rows)
    throw Error('같은 교실의 시간 칸을 선택하세요.');
  const spans = mergeKeys(s, target);
  for (const k of spans) {
    const [left, top, r, b] = bounds(k, s.merges[k]);
    if (left !== x || r !== x || top < target[1] || b > target[3]) throw Error('다른 병합 영역과 겹칩니다.');
  }
  const hours = new Set();
  each(rect, (k, col, row) => {
    const pos = slot(book, locations, col, row);
    if (!pos || pos.room !== start.room || pos.dayId !== start.dayId)
      throw Error('같은 교실과 요일 안에서만 늘릴 수 있습니다.');
    hours.add(pos.hour);
    if (row <= bottom) return;
    const dest = s.cells[k];
    if (
      dest?.v ||
      dest?.note ||
      dest?.link ||
      dest?.options ||
      dest?.strike ||
      (dest?.fill && dest.fill.toLowerCase() !== '#ffffff')
    )
      throw Error(k + '에 일정이나 지정 서식이 있어 늘리지 않았습니다.');
  });
  const time = interval(book, locations, rect);
  let text = c.v;
  // Explicit time ranges normally override the cell span in the parser.
  // Keep monthly source text intact in a linked weekly cell. Its booking
  // time comes from the selection, not from unrelated dates in the text.
  const parsed = extractTimeRange(text, [...hours]);
  if (parsed.matched && !linkedActivity(s, key)) {
    if (parsed.hours[0] !== start.hour || extractTimeRange(parsed.cleanedText, [...hours]).matched)
      throw Error('시작 칸에 맞는 시간 범위 하나만 입력하세요.');
    text = text.replace(parsed.matched, time.start + '~' + time.end);
  }
  return { key, rect, spans, text, fill: c.fill, ...time, hours: [...hours] };
}

export function applyBookingDrag(s, plan) {
  for (const k of plan.spans) delete s.merges[k];
  const [x, y, , bottom] = plan.rect;
  const c = s.cells[plan.key];
  s.cells[plan.key] = { ...c, v: plan.text, align: c.align || 'center', vertical: 'middle', wrap: true };
  s.merges[addr(x, y)] = [1, bottom - y + 1];
}
