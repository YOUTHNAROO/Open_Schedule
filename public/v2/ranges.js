import { addr, bounds, coords, each, mergeKeys, offsetFormula, setCell } from './model.js';

const pad = (n) => String(n).padStart(2, '0');
const mod = (n, d) => ((n % d) + d) % d;
const weekdays = ['월', '화', '수', '목', '금', '토', '일'];

// Only extrapolate unambiguous, regular series. Strings such as room numbers,
// telephone numbers and reservation titles repeat verbatim by default.
function seriesValue(text) {
  if (typeof text !== 'string' || !text.length) return;
  if (/^-?\d+(?:\.\d+)?$/.test(text)) {
    const width = /^0\d+$/.test(text) ? text.length : 0;
    return ['number', Number(text), (n) => String(+n.toFixed(10)).padStart(width, '0')];
  }
  let match = text.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (match)
    return [
      'clock',
      +match[1] * 60 + +match[2],
      (n) => pad(Math.floor(mod(n, 1440) / 60)) + ':' + pad(mod(n, 60)),
    ];
  match = text.match(/^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/);
  if (match) {
    const stamp = Date.UTC(+match[1], +match[3] - 1, +match[4]);
    if (new Date(stamp).getUTCMonth() !== +match[3] - 1) return;
    return [
      'date',
      stamp,
      (n) => {
        const d = new Date(n);
        return [d.getUTCFullYear(), pad(d.getUTCMonth() + 1), pad(d.getUTCDate())].join(match[2]);
      },
    ];
  }
  match = text.match(/^([월화수목금토일])(요일)?$/);
  if (match) return ['day', weekdays.indexOf(match[1]), (n) => weekdays[mod(n, 7)] + (match[2] || '')];
  match = text.match(/^(.+?)(\d+)(주차|교시|회차|차시|회|호|반)?$/);
  if (match && !/[-/.:()0-9]/.test(match[1]))
    return [
      'label:' + match[1] + ':' + match[3],
      +match[2],
      (n) => match[1] + String(n).padStart(match[2][0] === '0' ? match[2].length : 0, '0') + (match[3] || ''),
    ];
  match = text.match(/^(\d+)(주차|교시|회차|차시|회|호|반)$/);
  if (match) return [match[2], +match[1], (n) => n + match[2]];
}

export function series(values) {
  const pattern = values.map(seriesValue);
  const [type, start, format] = pattern[0] || [];
  if (!type || pattern.length < 2 || pattern.some((p) => p?.[0] !== type)) return;
  let step = pattern[1][1] - start;
  if (type === 'day' && Math.abs(step) > 3) step -= 7 * Math.sign(step);
  if (
    pattern.some(
      (p, i) => Math.abs(type === 'day' ? mod(start + i * step, 7) - p[1] : start + i * step - p[1]) > 1e-8,
    )
  )
    return;
  return (n) => format(start + step * n);
}

export function visibleAnchors(s, rect) {
  const hidden = new Set();
  for (const k of mergeKeys(s, rect)) {
    const box = bounds(k, s.merges[k]);
    if (box[0] < rect[0] || box[1] < rect[1] || box[2] > rect[2] || box[3] > rect[3])
      throw Error('병합된 셀 전체를 포함해 선택하세요.');
    each(box, (key) => {
      if (key !== k) hidden.add(key);
    });
  }
  return hidden;
}

// Source and target must be adjacent, equally wide or equally high ranges.
// Build the entire change before writing to avoid partial or hidden updates.
export function extendRange(s, source, target, vertical, auto = true) {
  const [x, y, r, b] = source;
  for (const rect of [source, target]) {
    if (
      rect[0] < 0 ||
      rect[1] < 0 ||
      rect[2] >= s.cols ||
      rect[3] >= s.rows ||
      rect[0] > rect[2] ||
      rect[1] > rect[3]
    )
      throw Error('채울 범위를 확인하세요.');
  }
  const srcHidden = visibleAnchors(s, source),
    dstHidden = visibleAnchors(s, target);
  const patterns = new Map(),
    plan = [];
  each(target, (k, i, j) => {
    const u = x + mod(i - x, r - x + 1),
      v = y + mod(j - y, b - y + 1),
      from = addr(u, v);
    const span = s.merges[from],
      dest = s.merges[k];
    if (
      (span && (i + span[0] - 1 > target[2] || j + span[1] - 1 > target[3])) ||
      (dest && span?.join() !== dest.join()) ||
      (dstHidden.has(k) && !srcHidden.has(from))
    )
      throw Error('병합한 칸과 같은 크기로 채워 주세요.');
    if (srcHidden.has(from)) return;
    const cell = { ...s.cells[from] };
    const line = vertical ? i : j;
    if (!patterns.has(line)) {
      const start = vertical ? y : x,
        end = vertical ? b : r;
      const values = Array.from(
        { length: end - start + 1 },
        (_, t) => s.cells[vertical ? addr(i, y + t) : addr(x + t, j)]?.v,
      );
      patterns.set(line, auto && !span ? series(values) : null);
    }
    cell.v = patterns.get(line)?.(vertical ? j - y : i - x) ?? offsetFormula(cell.v, i - u, j - v);
    plan.push([k, cell, span]);
  });
  for (const [key, cell, span] of plan) {
    if (span) {
      each(bounds(key, span), (k) => {
        if (k !== key) delete s.cells[k];
      });
      s.merges[key] = [...span];
    }
    setCell(s, key, cell);
  }
}

export function fillEdge(s, rect, vertical) {
  const [x, y, r, b] = rect;
  const [w, h] = s.merges[addr(x, y)] || [1, 1];
  if ((vertical && b - y < h) || (!vertical && r - x < w))
    throw Error('기준 셀과 채울 셀을 함께 선택하세요.');
  extendRange(
    s,
    vertical ? [x, y, r, y + h - 1] : [x, y, x + w - 1, b],
    vertical ? [x, y + h, r, b] : [x + w, y, r, b],
    vertical,
    false,
  );
}

export function fillInput(s, rect, value, blocked = () => false) {
  const covered = visibleAnchors(s, rect);
  each(rect, (key, x, y) => {
    if (!covered.has(key) && !blocked(x, y))
      setCell(s, key, { ...s.cells[key], v: offsetFormula(value, x - rect[0], y - rect[1]) });
  });
}

export function toggleReference(text, pos) {
  if (!text.startsWith('=')) return;
  for (const match of text.matchAll(
    /"(?:""|[^"])*"|'(?:''|[^'])*'|(?<![\w$])(\$?)([a-z]{1,3})(\$?)([1-9]\d*)\b(?![!(])/gi,
  )) {
    const [v, c, col, r, row] = match;
    if (!col || pos < match.index || pos > match.index + v.length) continue;
    // A1 -> $A$1 -> A$1 -> $A1 -> A1
    const replacement = (!c ? '$' : '') + col + (c === r ? '$' : '') + row;
    return { start: match.index, end: match.index + v.length, value: replacement };
  }
}

export function rangeStats(sheet, rect, read) {
  let count = 0,
    n = 0,
    sum = 0,
    min = Infinity,
    max = -Infinity;
  each(rect, (key, x, y) => {
    if (!sheet.cells[key]?.v) return;
    const v = read(sheet, x, y);
    if (v == null || v === '') return;
    count++;
    if (typeof v === 'number' && Number.isFinite(v)) {
      n++;
      sum += v;
      min = Math.min(v, min);
      max = Math.max(v, max);
    }
  });
  return n
    ? { 합계: sum, 평균: sum / n, 최소: min, 최대: max, 개수: count, '숫자 개수': n }
    : { 개수: count };
}

export function findMatches(s, read, options) {
  const { term, caseSensitive, exact, formulas, rect } = options;
  if (!term) return [];
  const query = caseSensitive ? term : term.toLowerCase();
  const result = [];
  for (const [k, c] of Object.entries(s.cells)) {
    if (!c.v) continue;
    const [x, y] = coords(k);
    if (rect && (x < rect[0] || y < rect[1] || x > rect[2] || y > rect[3])) continue;
    const value = formulas ? c.v : String(read(s, x, y) ?? '');
    const subject = caseSensitive ? value : value.toLowerCase();
    if (exact ? subject === query : subject.includes(query)) result.push({ k, x, y });
  }
  return result.sort((a, b) => a.y - b.y || a.x - b.x);
}
