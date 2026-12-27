// Large monthly XLSX files stay compressed at rest. Only the selected tab
// is converted to editor cells. Private workbook bytes are never in the repo.
import { activityColor } from './activity.js';
import { addr, coords, blank, each, bounds, preview, calculate, mergeKeys } from './model.js';
import { weeklyBook, weekDays, monthKey, ALL_ROOMS, DAYS } from './schedule.js';
import { HOURS } from '../js/constants.js';
import { formatIsoDate } from '../js/sheet-parser.js';

const attr = (node, name) => node?.getAttribute(name);
const all = (node, tag) => Array.from(node?.getElementsByTagName(tag) || []);
const first = (node, tag) => node?.getElementsByTagName(tag)[0];
const rich = (node) =>
  all(node, 't')
    .map((t) => t.textContent)
    .join('');
const flag = (node, tag) => !!first(node, tag) && attr(first(node, tag), 'val') !== '0';
const color = (node) => {
  const hex = attr(node, 'rgb');
  return /^[a-f0-9]{8}$/i.test(hex || '') ? '#' + hex.slice(2).toLowerCase() : undefined;
};
// Imported runs belong only to the immutable workbook. Keep them out of
// editor history, collaboration payloads and the editable plain-text value.
const importedRuns = new WeakMap();
export function originalRuns(base, key) {
  return importedRuns.get(base)?.get(key);
}
function readText(node) {
  const text = rich(node);
  const parts = all(node, 'r');
  if (!parts.length) return { text };
  const runs = parts.map((part) => {
    const props = first(part, 'rPr');
    const run = { text: rich(part) };
    if (!props) return run;
    const size = +attr(first(props, 'sz'), 'val');
    const font = attr(first(props, 'rFont'), 'val');
    if (size > 0) run.size = Math.min(size, 72);
    if (font && /^[\w 가-힣,-]+$/.test(font)) run.font = font;
    run.color = color(first(props, 'color'));
    for (const [tag, key] of [
      ['b', 'bold'],
      ['i', 'italic'],
      ['u', 'underline'],
      ['strike', 'strike'],
    ])
      if (first(props, tag)) run[key] = flag(props, tag);
    return run;
  });
  return runs.map((run) => run.text).join('') === text ? { text, runs } : { text };
}
const resolvePath = (base, rel) => new URL(rel, 'https://local.invalid/' + base).pathname.slice(1);
function readStyles(xml) {
  const list = (tag) => Array.from(first(xml, tag)?.children || []);
  const fonts = list('fonts'),
    fills = list('fills'),
    borders = list('borders');
  const formats = new Map(list('numFmts').map((f) => [attr(f, 'numFmtId'), attr(f, 'formatCode')]));
  return list('cellXfs').map((xf) => {
    const font = fonts[+attr(xf, 'fontId')],
      fill = fills[+attr(xf, 'fillId')],
      border = borders[+attr(xf, 'borderId')];
    const a = first(xf, 'alignment'),
      align = attr(a, 'horizontal'),
      vertical = attr(a, 'vertical');
    const style = {},
      size = +attr(first(font, 'sz'), 'val');
    if (size > 0) style.size = Math.min(72, size);
    const family = attr(first(font, 'name'), 'val');
    if (family && family !== 'Arial' && /^[\w 가-힣]+$/.test(family)) style.font = family;
    for (const [tag, key] of [
      ['b', 'bold'],
      ['i', 'italic'],
      ['u', 'underline'],
      ['strike', 'strike'],
    ])
      if (flag(font, tag)) style[key] = true;
    if (color(first(font, 'color'))) style.color = color(first(font, 'color'));
    if (color(first(fill, 'fgColor'))) style.fill = color(first(fill, 'fgColor'));
    if (['left', 'center', 'right'].includes(align)) style.align = align;
    if (['top', 'center', 'bottom'].includes(vertical))
      style.vertical = vertical === 'center' ? 'middle' : vertical;
    if (attr(a, 'wrapText') === '1') style.wrap = true;
    if (border && Array.from(border.children).some((n) => attr(n, 'style'))) style.border = 'all';
    return { style, format: formats.get(attr(xf, 'numFmtId')) };
  });
}
function displayed(value, fmt) {
  if (fmt === 'yyyy년 m월 dddd' && Number.isFinite(+value)) {
    const dt = new Date((+value - 25569) * 86400000);
    return (
      dt.getUTCFullYear() + '년 ' + (dt.getUTCMonth() + 1) + '월 ' + '일월화수목금토'[dt.getUTCDay()] + '요일'
    );
  }
  return value;
}
export function archiveReader(bytes) {
  let total = 0;
  const parts = fflate.unzipSync(bytes, {
    filter: (entry) => {
      if (!/^xl\/.*(?:\.xml|\.rels)$/.test(entry.name)) return false;
      total += entry.originalSize;
      if (total > 100 * 1024 * 1024) throw Error('압축 해제 후 100MB가 넘는 파일입니다.');
      return true;
    },
  });
  function xml(path) {
    if (!parts[path]) return null;
    const node = new DOMParser().parseFromString(fflate.strFromU8(parts[path]), 'application/xml');
    if (first(node, 'parsererror')) throw Error('문서 내부 형식 오류');
    return node;
  }
  function relations(path) {
    const file = path.replace(/([^/]+)$/, '_rels/$1.rels');
    return new Map(
      all(xml(file), 'Relationship').map((r) => [attr(r, 'Id'), resolvePath(path, attr(r, 'Target'))]),
    );
  }
  const index = 'xl/workbook.xml',
    rel = relations(index);
  const tabs = all(xml(index), 'sheet').map((node, i) => {
    const name = attr(node, 'name'),
      match = name.match(/^(\d{4})년\s*(\d{1,2})월$/);
    return {
      i,
      name,
      hidden: ['hidden', 'veryHidden'].includes(attr(node, 'state')),
      path: rel.get(attr(node, 'r:id')),
      month: match ? match[1] + '-' + match[2].padStart(2, '0') : null,
    };
  });
  if (!tabs.length || tabs.length > 256) throw Error('시트 목록을 확인하세요.');
  const strings = all(xml('xl/sharedStrings.xml'), 'si').map(readText);
  const styles = readStyles(xml('xl/styles.xml'));
  function readTab(i) {
    const tab = tabs[i],
      root = xml(tab.path);
    if (!root) throw Error('시트 내용을 읽지 못했습니다.');
    const s = blank(tab.name);
    const runs = new Map();
    importedRuns.set(s, runs);
    s.rows = 60;
    s.cols = 26;
    const fit = (k) => {
      const [x, y] = coords(k);
      s.cols = Math.max(s.cols, x + 1);
      s.rows = Math.max(s.rows, y + 1);
      if (s.cols > 200 || s.cols * s.rows > 50000) throw Error('한 탭에 표시할 수 있는 범위를 초과합니다.');
    };
    for (const col of all(root, 'col')) {
      const w = +attr(col, 'width');
      const end = Math.min(200, +attr(col, 'max'));
      if (w > 0)
        for (let x = +attr(col, 'min') - 1; x < end; x++)
          s.widths[x] = Math.max(34, Math.min(Math.round(w * 8), 600));
    }
    const covered = new Set();
    for (const span of all(root, 'mergeCell')) {
      const [a, b] = attr(span, 'ref').split(':');
      if (!b) continue;
      fit(b);
      const [x, y] = coords(a),
        [r, d] = coords(b);
      if (r < x || d < y || (r === x && d === y)) continue;
      s.merges[a] = [r - x + 1, d - y + 1];
      each([x, y, r, d], (k) => {
        if (k !== a) covered.add(k);
      });
    }
    for (const row of all(root, 'row')) {
      const y = +attr(row, 'r') - 1,
        h = +attr(row, 'ht');
      if (h > 0 && y < 2000) s.heights[y] = Math.min(500, Math.round((h * 4) / 3));
    }
    for (const node of all(root, 'c')) {
      const key = attr(node, 'r'),
        type = attr(node, 't'),
        value = first(node, 'v')?.textContent;
      const formula = first(node, 'f')?.textContent;
      const xf = styles[+attr(node, 's')];
      const string = type === 's' ? strings[+value] : type === 'inlineStr' ? readText(node) : null;
      const v = formula
        ? '=' + formula
        : type === 's' || type === 'inlineStr'
          ? string?.text
          : displayed(value, xf?.format);
      if (string?.runs && !formula) runs.set(key, string.runs);
      if (covered.has(key) && !v) continue;
      if (!v && !xf?.style?.fill && !xf?.style?.border && !s.merges[key]) continue;
      fit(key);
      s.cells[key] = { ...xf?.style };
      if (v != null && v !== '') s.cells[key].v = v;
    }
    for (const rule of all(root, 'dataValidation')) {
      const text = first(rule, 'formula1')?.textContent;
      if (attr(rule, 'type') !== 'list' || !/^"[^"]*"$/.test(text || '')) continue;
      for (const k of (attr(rule, 'sqref') || '').split(/\s+/)) {
        if (!/^[A-Z]+[1-9]\d*$/.test(k)) continue;
        fit(k);
        (s.cells[k] ??= {}).options = text.slice(1, -1).split(',');
      }
    }
    const links = new Map(
      all(xml(tab.path.replace(/([^/]+)$/, '_rels/$1.rels')), 'Relationship')
        .filter((r) => attr(r, 'Type')?.endsWith('/hyperlink'))
        .map((r) => [attr(r, 'Id'), attr(r, 'Target')]),
    );
    for (const item of all(root, 'hyperlink')) {
      const k = attr(item, 'ref'),
        url = links.get(attr(item, 'r:id'));
      if (!/^[A-Z]+[1-9]\d*$/.test(k) || !/^https?:\/\/\S+$/i.test(url)) continue;
      fit(k);
      (s.cells[k] ??= {}).link = url;
    }
    for (const path of relations(tab.path).values()) {
      if (!/\/comments\d*\.xml$/.test(path)) continue;
      for (const comment of all(xml(path), 'comment')) {
        const k = attr(comment, 'ref');
        fit(k);
        (s.cells[k] ??= {}).note = rich(comment);
      }
    }
    return s;
  }
  return { tabs, readTab, bytes };
}

// Keep small local changes separate from immutable source tabs. Reopening an
// archive never writes over the original. Missing keys represent deletions.
export function delta(base, sheet) {
  const result = {};
  for (const field of ['cells', 'merges', 'widths', 'heights']) {
    const d = {};
    for (const k of new Set([...Object.keys(base[field]), ...Object.keys(sheet[field])])) {
      if (JSON.stringify(base[field][k]) !== JSON.stringify(sheet[field][k])) d[k] = sheet[field][k] ?? null;
    }
    if (Object.keys(d).length) result[field] = d;
  }
  return result;
}
export function withDelta(base, diff) {
  const next = structuredClone(base);
  if (diff)
    for (const field of ['cells', 'merges', 'widths', 'heights']) {
      for (const [k, v] of Object.entries(diff[field] || {})) {
        if (v === null) delete next[field][k];
        else next[field][k] = v;
      }
    }
  return next;
}

// A booking written on the previous month's sheet can belong to the next
// month. Regular classes, on the other hand, belong to the displayed month.
export function archiveWeek(id, tabs, load, parser = globalThis.FormulaParser, resolveTab, onSources) {
  const book = weeklyBook(id),
    dates = weekDays(id),
    months = new Map();
  for (const date of dates)
    for (const offset of [0, -1, 1]) {
      const key = monthKey(new Date(date.getFullYear(), date.getMonth() + offset, 1));
      const tab = tabs.find((t) => t.month === key);
      if (!tab || months.has(key)) continue;
      const sheet = load(tab.i);
      const read = calculate([sheet], parser, resolveTab);
      const entries = [],
        annotations = [];
      const origins = new Map();
      function sourceAt(address) {
        if (!origins.has(address)) {
          const cell = sheet.cells[address];
          // A formula has a different address space in the weekly grid.
          const text = cell.v ?? '';
          const value = text.startsWith('=') ? String(read(sheet, ...coords(address)) ?? '') : text;
          origins.set(address, { tab: tab.i, name: sheet.name, address, text, value, note: cell.note });
        }
        return origins.get(address);
      }
      const { deptManagedSlots } = preview(
        sheet,
        read,
        (x, y, slot, address) => {
          const cell = sheet.cells[address];
          if (cell?.note && !cell.v?.trim()) annotations.push({ ...slot, source: sourceAt(address) });
        },
        (address, item) => entries.push({ ...item, source: sourceAt(address) }),
      );
      months.set(key, { entries, deptManagedSlots, annotations });
    }
  let matched = false;
  for (const [i, date] of dates.entries()) {
    const parsed = months.get(monthKey(date)),
      s = book.sheets[i],
      day = DAYS[i].id;
    const slots = new Map();
    const add = (row, hour, type) => {
      const x = 1 + ALL_ROOMS.indexOf(row.room),
        y = 1 + 2 * HOURS.indexOf(hour);
      if (!x || y < 1 || row.strikethrough) return;
      const k = addr(x, y),
        prev = slots.get(k);
      const title = [row.teamName, row.teacherName ? '(' + row.teacherName + ')' : '']
        .filter(Boolean)
        .join('\n');
      // A dated event can share the hour with a regular class. Only replace a
      // background-only department marker. Keep every distinct source cell.
      const slot =
        prev && (prev.type > 0 || !type)
          ? prev
          : { activities: new Map(), sources: new Map(), notes: new Set() };
      if (title) slot.activities.set(title, { title: row.teamName, teacher: row.teacherName || '' });
      if (row.source) {
        slot.sources.set(row.source.tab + ':' + row.source.address, row.source);
        if (row.source.note) slot.notes.add(row.source.note);
      }
      if (title && row.department) slot.notes.add(row.department);
      if (title && (slot.type == null || type > slot.type)) {
        slot.type = type;
        slot.fill = row.sheetColor || activityColor(row.teamName) || '#e0f2fe';
        slot.autoFill = !row.sheetColor;
      }
      slots.set(k, slot);
    };
    for (const row of parsed?.deptManagedSlots || [])
      if (row.dayId === day) for (const hour of row.hours) add(row, hour, 0);
    const iso = formatIsoDate(date);
    for (const data of months.values())
      for (const row of data.entries) {
        if (row.dateIso ? row.dateIso !== iso : data !== parsed || row.dayId !== day) continue;
        const priority = row.dateIso ? (data === parsed ? 3 : 2) : 1;
        for (const hour of row.hours) add(row, hour, priority);
      }
    // Blank cells can have a note of their own, including on a merged time
    // range. Attach them after the scheduled entries so they never replace one.
    for (const row of parsed?.annotations || []) if (row.dayId === day) add(row, row.hour, 0);
    for (const [k, { activities, fill, notes, sources, autoFill }] of slots) {
      matched = true;
      const origins = [...sources.values()];
      const summary = [...activities.keys()].join('\n\n');
      // Keep one verbatim copy per address, even when two addresses have
      // identical text. A merged range can yield the same origin many times.
      const raw = origins
        .filter((o) => o.text.trim())
        .map((o) => o.value)
        .join('\n\n');
      const v = raw && !raw.startsWith('=') ? raw : summary;
      const cell = (s.cells[k] = { align: 'center', vertical: 'middle', wrap: true });
      if (v) cell.v = v;
      if (notes.size) cell.note = [...notes].join('\n');
      if (origins.length) {
        onSources?.(i, k, origins);
        // Derived metadata lives outside editable cells and their shared deltas.
        if (raw) (s.slotActivities ??= {})[k] = { v, summary, items: [...activities.values()] };
      }
      if (!fill) continue;
      cell.fill = fill;
      const [r, g, b] = fill
        .slice(1)
        .match(/../g)
        .map((v) => parseInt(v, 16));
      if (autoFill) cell.autoFill = true;
      if (0.299 * r + 0.587 * g + 0.114 * b < 135) {
        cell.color = '#ffffff';
        if (autoFill) cell.autoInk = true;
      }
      s.merges[k] = [1, 2];
    }
  }
  book.fromArchive = matched;
  return book;
}

// Only save deliberate weekly overrides. Rebuilding the rest from the
// monthly sheet keeps corrections visible in weeks that were edited before.
export function weeklyOverrides(base, book) {
  return book.sheets.map((s, i) => delta(base.sheets[i], s));
}
export function applyOverrides(base, edits) {
  const next = {
    ...base,
    sheets: base.sheets.map((s, i) => {
      const diff = edits?.[i];
      const copy = withDelta(s, diff);
      // An explicit half-hour edit must not disappear under a new hourly span.
      for (const key of Object.keys(diff?.cells || {})) {
        if (!diff.cells[key]) continue;
        const [x, y] = coords(key);
        for (const anchor of mergeKeys(copy, [x, y, x, y])) {
          if (key !== anchor && !diff.merges?.[anchor]) delete copy.merges[anchor];
        }
      }
      for (const [anchor, span] of Object.entries(diff?.merges || {})) {
        if (!span) continue;
        each(bounds(anchor, span), (k) => {
          if (k !== anchor) {
            delete copy.cells[k];
            delete copy.merges[k];
          }
        });
      }
      return copy;
    }),
  };
  return next;
}
