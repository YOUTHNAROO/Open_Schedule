import { ALL_ROOMS, parseSheetMatrix } from '../js/sheet-parser.js';
import { DAYS } from '../js/constants.js';

export const blank = (name) => ({
  name,
  rows: 150,
  cols: 26,
  cells: {},
  merges: {},
  widths: {},
  heights: {},
});
export const letter = (x) =>
  x < 26 ? String.fromCharCode(65 + x) : letter(Math.floor(x / 26) - 1) + letter(x % 26);
export const addr = (x, y) => letter(x) + (y + 1);
export function coords(key) {
  const parts = /^([A-Z]+)([1-9]\d*)$/.exec(key);
  if (!parts) throw Error('셀 주소를 확인하세요.');
  return [[...parts[1]].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0) - 1, +parts[2] - 1];
}
export function each([x1, y1, x2, y2], fn) {
  for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) fn(addr(x, y), x, y);
}
export function bounds(key, [w, h]) {
  const [x, y] = coords(key);
  return [x, y, x + w - 1, y + h - 1];
}
export function intersects([x, y, r, b], [i, j, k, l]) {
  return x <= k && i <= r && y <= l && j <= b;
}
export function mergeKeys(sheet, rect) {
  return Object.keys(sheet.merges).filter((k) => intersects(rect, bounds(k, sheet.merges[k])));
}
export function setCell(sheet, key, cell) {
  const clean = Object.fromEntries(Object.entries(cell).filter(([, v]) => v || v === 0));
  if (Object.keys(clean).length) sheet.cells[key] = clean;
  else delete sheet.cells[key];
}
export function merge(sheet, rect) {
  const [x, y, r, b] = rect,
    id = addr(x, y);
  if (x === r && y === b) throw Error('병합할 셀을 두 개 이상 선택하세요.');
  if (mergeKeys(sheet, rect).length) throw Error('겹치는 셀의 병합을 먼저 해제하세요.');
  each(rect, (k) => {
    if (k !== id && sheet.cells[k]?.v) throw Error('다른 셀에도 내용이 있어 병합할 수 없습니다.');
  });
  sheet.merges[id] = [r - x + 1, b - y + 1];
}
export function unmerge(sheet, key) {
  const { v, autoFill, autoInk, ...style } = sheet.cells[key] || {};
  if (autoFill) delete style.fill;
  if (autoInk) delete style.color;
  each(bounds(key, sheet.merges[key]), (k) => {
    if (k !== key && !sheet.cells[k]) setCell(sheet, k, style);
  });
  delete sheet.merges[key];
}
export function parseTSV(text) {
  const data = [['']];
  let quoted = false;
  const src = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  for (let i = 0; i < src.length; i++) {
    const row = data.at(-1),
      ch = src[i];
    if (ch === '"' && quoted && src[i + 1] === '"') {
      row[row.length - 1] += '"';
      i++;
    } else if (ch === '"' && (quoted || !row.at(-1))) quoted = !quoted;
    else if (ch === '\n' && !quoted) data.push(['']);
    else if (ch === '\t' && !quoted) row.push('');
    else row[row.length - 1] += ch;
  }
  return data;
}
export function asTSV(sheet, [x, y, r, b]) {
  const lines = [];
  for (let j = y; j <= b; j++) {
    const row = [];
    for (let i = x; i <= r; i++) {
      const value = String(sheet.cells[addr(i, j)]?.v ?? '');
      row.push(/[\n"\t]/.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value);
    }
    lines.push(row.join('\t'));
  }
  return lines.join('\n');
}
export function offsetFormula(v, dx, dy) {
  if (!v?.startsWith('=')) return v;
  return v.replace(
    /"(?:""|[^"])*"|'(?:''|[^'])*'|(\$?)([A-Z]{1,3})(\$?)([1-9]\d*)\b(?![!(])/gi,
    (m, a, col, b, row) => {
      if (!col) return m;
      const [x, y] = coords(col.toUpperCase() + row);
      const i = x + (a ? 0 : dx),
        j = y + (b ? 0 : dy);
      return i < 0 || j < 0 ? '#REF!' : a + letter(i) + b + (j + 1);
    },
  );
}
export function paste(sheet, rect, text, source, mode = 'all') {
  const [x, y, r, b] = rect;
  const data = parseTSV(text);
  const w = source?.width || Math.max(...data.map((row) => row.length)),
    h = source?.height || data.length;
  const width = (r - x + 1) % w === 0 ? r - x + 1 : w,
    height = (b - y + 1) % h === 0 ? b - y + 1 : h;
  if (x + width > sheet.cols || y + height > sheet.rows)
    throw Error('붙여넣기 전에 행이나 열을 더 추가하세요.');
  const target = [x, y, x + width - 1, y + height - 1];
  const covered = new Set(),
    spans = {};
  const full = source && mode === 'all';
  for (const key of mergeKeys(sheet, target)) {
    const box = bounds(key, sheet.merges[key]);
    if (box[0] < x || box[1] < y || box[2] > target[2] || box[3] > target[3])
      throw Error('병합된 셀 전체에 붙여넣으세요.');
    each(box, (k) => {
      if (k !== key) covered.add(k);
    });
  }
  const writes = [];
  each(target, (k, i, j) => {
    const u = (i - x) % w,
      t = (j - y) % h;
    const key = source ? addr(source.x + u, source.y + t) : null;
    const original = source?.cells[key] || {};
    const old = sheet.cells[k] || {};
    const span = source?.merges[key];
    if (covered.has(k)) {
      if ((w > 1 || h > 1) && (original.v || span || (!source && data[t][u])))
        throw Error('병합된 칸에 여러 값이 겹칩니다.');
      return;
    }
    if (full && span) {
      if (
        i + span[0] > x + width ||
        j + span[1] > y + height ||
        (sheet.merges[k] && sheet.merges[k].join() !== span.join())
      )
        throw Error('병합 크기가 다릅니다.');
      each(bounds(k, span), (a) => {
        if (a !== k && sheet.merges[a]) throw Error('병합 범위가 겹칩니다.');
      });
      spans[k] = [...span];
    }
    let next = { ...old };
    if (!source) next.v = data[t][u] ?? '';
    else if (mode === 'formats') {
      const { v, note, link, ...style } = original;
      next = { ...style, v: old.v, note: old.note, link: old.link };
    } else if (mode === 'values') next.v = data[t]?.[u] ?? '';
    else {
      const v = source.cut ? original.v : offsetFormula(original.v, i - u - source.x, j - t - source.y);
      if (mode === 'formulas') {
        if (!v?.startsWith('=')) return;
        next.v = v;
      } else next = { ...original, v };
    }
    writes.push([k, next]);
  });
  for (const [k, c] of writes) setCell(sheet, k, c);
  Object.assign(sheet.merges, spans);
  return target;
}

export const numeric = (v) =>
  typeof v === 'string' && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v) ? Number(v) : v;
export function calculate(sheets, Parser, resolveTab) {
  // Load other months only when a formula refers to them. This cache lasts
  // for a single calculation pass, so edits invalidate dependent results.
  const pages = new Map(sheets.map((page) => [page.name, page]));
  function byName(name) {
    if (!pages.has(name) && resolveTab) pages.set(name, resolveTab(name));
    return pages.get(name);
  }
  const cache = new Map(),
    active = new Set(),
    parsers = [];
  function read({ sheet, row, col }) {
    const page = byName(sheet);
    if (!page || col < 1 || row < 1 || col > page.cols || row > page.rows) return '#REF!';
    const key = addr(col - 1, row - 1),
      id = sheet + '!' + key;
    const value = page.cells[key]?.v ?? '';
    if (!value.startsWith('=')) return value === '' ? null : numeric(value);
    if (active.has(id) || active.size > 60) throw Error('#REF!');
    if (cache.has(id)) return cache.get(id);
    active.add(id);
    let result;
    try {
      const parser = (parsers[active.size] ??= new Parser({ onCell: read, onRange: range }));
      result = parser.parse(value.slice(1), { sheet, row, col });
      if (typeof result === 'object') result = String(result);
    } catch (e) {
      result = e.message === '#REF!' ? '#REF!' : '#ERROR!';
    } finally {
      active.delete(id);
    }
    cache.set(id, result);
    return result;
  }
  function range({ sheet, from, to }) {
    const page = byName(sheet);
    if (!page) throw Error('#REF!');
    const rows = [];
    for (let row = from.row; row <= Math.min(to.row, page.rows); row++) {
      const line = [];
      for (let col = from.col; col <= Math.min(to.col, page.cols); col++)
        line.push(read({ sheet, row, col }));
      rows.push(line);
    }
    return rows;
  }
  return (sheet, x, y) => read({ sheet: sheet.name, row: y + 1, col: x + 1 });
}
export function format(value, cell) {
  if (value == null) return '';
  if (typeof value !== 'number') return String(value);
  if (!cell.number && cell.decimals == null) return String(value);
  const options = {};
  if (cell.number === 'percent') options.style = 'percent';
  if (cell.number === 'won') Object.assign(options, { style: 'currency', currency: 'KRW' });
  if (cell.decimals != null) options.maximumFractionDigits = options.minimumFractionDigits = cell.decimals;
  return value.toLocaleString('ko-KR', options);
}
export function monthName(date = new Date(), delta = 0) {
  const d = new Date(date.getFullYear(), date.getMonth() + delta, 1);
  return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월';
}
export function timetable(name = monthName(), sample = false) {
  const sheet = blank(name);
  sheet.rows = 200;
  sheet.widths[0] = 80;
  const time = (h) => String(9 + Math.floor(h / 2)).padStart(2, '0') + (h % 2 ? ':30' : ':00');
  for (const [i, d] of DAYS.entries()) {
    const start = i * 28;
    sheet.cells[addr(0, start)] = {
      v: name + ' ' + d.fullLabel,
      bold: true,
      fill: '#d9ead3',
      align: 'center',
      size: 12,
    };
    sheet.heights[start] = 32;
    // Short title merge leaves the rest of the room headers in view.
    sheet.merges[addr(0, start)] = [4, 1];
    ['시간', ...ALL_ROOMS].forEach((room, x) => {
      sheet.cells[addr(x, start + 1)] = { v: room, fill: '#e8eaed', bold: true, align: 'center' };
      if (room.length > 6) sheet.widths[x] = 125;
    });
    sheet.heights[start + 1] = 26;
    for (let y = 0; y < 26; y++)
      sheet.cells[addr(0, start + y + 2)] = { v: time(y), align: 'center', fill: '#f8f9fa' };
    if (sample) {
      const examples = [
        [1, 0, 3, '배드민턴', '#b6d7a8'],
        [2, 2, 2, '요가', '#d9d2e9'],
        [3, 0, 2, '피아노 기초', '#ffe6dd'],
        [4, 3, 2, '통기타 교실', '#fff2cc'],
        [5, 0, 3, '창의 미술', '#ffe6dd'],
        [6, 4, 2, '진로 탐색', '#c9daf8'],
        [7, 1, 3, '과학 실험', '#fff2cc'],
        [8, 5, 2, '기획 회의', '#cfe2f3'],
        [9, 0, 2, '독서 교실', '#ffe6dd'],
        [1, 6, 4, '하프타임', '#f6b26b'],
        [3, 6, 2, '피아노 중급', '#ffe6dd'],
        [5, 8, 2, '그림책 교실', '#fff2cc'],
        [2, 10, 3, '스트레칭', '#d9d2e9'],
        [4, 11, 4, '다힘', '#cfe2f3'],
        [6, 10, 2, '보드게임', '#cfe2f3'],
        [7, 13, 3, '코딩 교실', '#c9daf8'],
        [1, 16, 4, '농구 교실', '#b6d7a8'],
        [8, 17, 2, '나루지기', '#cfe2f3'],
      ];
      examples.forEach(([x, y, h, v, fill]) => {
        const key = addr(x, start + 2 + y + (i % 3));
        sheet.cells[key] = { v, fill, align: 'center', wrap: true };
        sheet.merges[key] = [1, h];
      });
    }
  }
  return sheet;
}
export function preview(sheet, read, onSlot, onEntry) {
  const values = [],
    backgrounds = [],
    fontLines = [];
  const cells = { ...sheet.cells },
    owners = {};
  for (const [key, span] of Object.entries(sheet.merges))
    each(bounds(key, span), (k) => {
      cells[k] = cells[key];
      owners[k] = key;
    });
  for (let y = 0; y < sheet.rows; y++) {
    const row = Array.from({ length: sheet.cols }, (_, x) => cells[addr(x, y)]);
    values.push(
      row.map((c, x) => {
        if (!c?.v?.startsWith('=')) return c?.v || '';
        const owner = owners[addr(x, y)];
        return owner ? read(sheet, ...coords(owner)) : read(sheet, x, y);
      }),
    );
    backgrounds.push(row.map((c) => c?.fill || ''));
    fontLines.push(row.map((c) => (c?.strike ? 'line-through' : '')));
  }
  return parseSheetMatrix({
    sheetName: sheet.name,
    values,
    backgrounds,
    fontLines,
    onSlot:
      onSlot &&
      ((x, y, slot) => {
        const k = addr(x, y);
        onSlot(x, y, slot, owners[k] || k);
      }),
    preserveOverlaps: true,
    onEntry:
      onEntry &&
      ((x, y, item) => {
        const k = addr(x, y);
        onEntry(owners[k] || k, item);
      }),
  });
}
