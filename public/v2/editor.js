import { collaboration } from './live.js';
import { pageId, same, rebasePage } from './live-model.js';
import { saveArchive } from './save-archive.js';
import { paintText, visibleInk } from './cell-text.js';
import { toBase64, fromBase64, inspectWorkbook, totals, tabCounts } from './workbook-source.js';
import { editingMenu, shortcutFor, stamp } from './sheet-commands.js';
import { extendRange, fillEdge, fillInput, rangeStats, visibleAnchors } from './ranges.js';
import { installGestures, positionHandle } from './gestures.js';
import { clearAutomaticFill, colorEdits } from './activity.js';
import { applyBookingDrag, interval, planBookingDrag } from './booking-range.js';
import { createDiscussion } from './discussion.js';
import { installFind, findInWorkbook } from './find.js';
import { toTable, fromTable, transpose } from './clipboard.js';
import { ALL_ROOMS, DAYS, HOURS } from '../js/constants.js';
import { formatIsoDate } from '../js/sheet-parser.js';
import { selectedBooking, showBookings } from './booking-details.js';
import { setupStaff } from './staff.js';
import { bookingBlock, practiceSession } from './requests.js';
import { attachCompletion, buildCandidates } from './autocomplete.js';
import { platformMenus, platformTools } from './features.js';
import { icons } from './vendor/icons.js';
import {
  addr,
  blank,
  coords,
  letter,
  each,
  mergeKeys,
  bounds,
  merge,
  unmerge,
  calculate,
  format,
  paste,
  asTSV,
  setCell,
  preview,
  timetable,
  monthName,
} from './model.js';
import { loadFile, exportFile, fonts, MAX_CELLS } from './workbook.js';

import { platform, embedded, staffHome, demo, setupPlatform, renderDates, statusText } from './platform.js';
import {
  weeklyBook,
  weekPreview,
  fillFromReservations,
  isHeader,
  getWeekId,
  weekDays,
  monthWeeks,
} from './schedule.js';
const $ = (id) => document.getElementById(id);
const el = (type, text) => {
  const e = document.createElement(type);
  if (text != null) e.textContent = text;
  return e;
};
const svg = (name) => '<svg aria-hidden="true" viewBox="0 0 24 24" class="ico">' + icons[name] + '</svg>';
const btn = (action, title, content, cls = '') => {
  const b = el('button');
  b.dataset.do = action;
  b.title = title;
  b.ariaLabel = title;
  b.className = cls;
  if (content) b.innerHTML = content;
  else b.textContent = title;
  return b;
};
const icon = (action, title, name, cls) => btn(action, title, svg(name), cls);
const sep = () => {
  const e = el('span');
  e.className = 'sep';
  return e;
};
const tool = (id, t, name) => icon(id, t, name);
const drop = (id, t, name) => btn(id, t, svg(name) + '<i></i>');
const input = $('input'),
  address = $('address'),
  popup = $('popup'),
  dialog = $('dialog'),
  body = $('dialog-body'),
  grid = $('grid');
const session = window.scheduleSession;
const scope = demo
  ? session
    ? 'example-' + session.initial.actor
    : 'example'
  : 'staff-' + session.initial.actor;

const rootPrefix = 'open-schedule-v2:' + scope + ':';
let prefix = rootPrefix,
  live;
import {
  archiveReader,
  originalRuns,
  delta,
  withDelta,
  archiveWeek,
  weeklyOverrides,
  applyOverrides,
} from './archive.js';
import { monthKey } from './schedule.js';
const bundled = $('schedule-data')?.textContent.trim();
let archive = null,
  weekBase,
  monthlyPlan,
  locations;
function template(id) {
  const [y, m] = id.split('-').map(Number);
  return timetable(monthName(new Date(y, m - 1, 1)));
}
function localMonth(id) {
  return withDelta(template(id), stored(prefix + 'month-' + id, true));
}
function resolveNamedTab(name) {
  const tab = archive?.tabs.find((t) => t.name === name);
  if (tab) return archiveTab(tab.i);
  const match = /^(\d{4})년 (1[0-2]|[1-9])월$/.exec(name);
  if (match) {
    const id = match[1] + '-' + match[2].padStart(2, '0');
    if (stored(prefix + 'month-' + id, true)) return localMonth(id);
  }
}
function openMonth(date, redraw = true) {
  month = new Date(date.getFullYear(), date.getMonth(), 1);
  const id = monthKey(month),
    tab = archive?.tabs.find((t) => t.month === id);
  if (tab) return openArchiveTab(tab.i, redraw);
  week = getWeekId(month);
  const s = localMonth(id);
  book = { monthId: id, title: s.name, sheets: [s], index: 0 };
  if (redraw) afterSwitch();
}
function afterSwitch() {
  back.length = 0;
  forward.length = 0;
  brush = null;
  persist();
  render(true);
  document.body.classList.remove('show-dates');
}
function pack(obj) {
  return toBase64(fflate.zlibSync(fflate.strToU8(JSON.stringify(obj)), { level: 3 }));
}
function unpack(text) {
  return text ? JSON.parse(fflate.strFromU8(fflate.unzlibSync(fromBase64(text)))) : null;
}
function draftKeys() {
  return live?.active ? live.pages.map((p) => prefix + p) : Object.keys(localStorage);
}
function stored(k, compressed = false) {
  if (live?.active && k.startsWith(prefix)) {
    const name = k.slice(prefix.length);
    if (name.startsWith('overrides-')) {
      return Array.from({ length: 7 }, (_, i) => live.read('week-' + name.slice(10) + '-' + i) || {});
    }
    return live.read(name);
  }
  try {
    const v = localStorage.getItem(k);
    return compressed ? unpack(v) : JSON.parse(v);
  } catch {
    return null;
  }
}
function baseTab(i) {
  if (!archive.cache.has(i)) {
    if (archive.cache.size > 3) archive.cache.delete(archive.cache.keys().next().value);
    archive.cache.set(i, archive.readTab(i));
  }
  return archive.cache.get(i);
}
function archiveTab(i) {
  const base = baseTab(i),
    diff = stored(prefix + 'tab-' + i, true);
  if (!live?.active || !diff) return withDelta(base, diff);
  // The server cannot know an imported workbook's dimensions. Discard
  // out-of-bounds entries before using row and column indexes in the grid.
  const safe = {};
  for (const [field, values] of Object.entries(diff)) {
    safe[field] = {};
    for (const [k, v] of Object.entries(values)) {
      if (field === 'widths' || field === 'heights') {
        if (+k >= (field === 'widths' ? base.cols : base.rows)) continue;
      } else {
        const [x, y] = coords(k),
          span = field === 'merges' && v ? v : [1, 1];
        if (x + span[0] > base.cols || y + span[1] > base.rows) continue;
      }
      safe[field][k] = v;
    }
  }
  return withDelta(base, safe);
}
function mountArchive(data) {
  const first = data.tabs.find((t) => t.month && !t.hidden) || data.tabs[0];
  const sheet = data.readTab(first.i);
  let signature = 0;
  for (const n of data.bytes) signature = (Math.imul(signature, 31) + n) >>> 0;
  prefix = rootPrefix + 'archive-' + signature + ':';
  archive = { ...data, signature, cache: new Map([[first.i, sheet]]) };
  const last = stored(prefix + 'view');
  if (last?.week && last.weekly) {
    week = last.week;
    month = new Date(last.month);
    book = initialWeek(week);
    book.index = last.index ?? 0;
  } else if (last?.localMonth) openMonth(new Date(last.month), false);
  else openArchiveTab(data.tabs[last?.tab]?.i ?? first.i, false);
}
function openArchiveTab(i, redraw = true) {
  const tab = archive.tabs[i],
    sheet = archiveTab(i);
  if (tab.month) {
    const [year, m] = tab.month.split('-').map(Number);
    month = new Date(year, m - 1, 1);
    week = getWeekId(month);
  }
  book = { tab: i, monthId: tab.month, title: tab.name, sheets: [sheet], index: 0 };
  if (redraw) afterSwitch();
}
function archiveControls() {
  const dates = $('dates');
  if (!$('archiveNav')) {
    const nav = el('div');
    nav.id = 'archiveNav';
    dates.insertBefore(nav, $('monthbar'));
  }
  const raw = btn('monthInput', '월별 시간표 입력');
  raw.classList.toggle('active', !!book.monthId);
  $('archiveNav').replaceChildren(raw);
  if (!archive && !demo && !live?.active) {
    const open = btn('open', '기존 시간표 열기');
    open.prepend(document.createRange().createContextualFragment(svg('folder_open')));
    $('archiveNav').prepend(open);
  }
  if (archive) {
    if (!lists['파일'].some((v) => v?.[0] === 'archiveIndex'))
      lists['파일'].push(
        null,
        ['saveArchive', '수정본 전체 내려받기 (.xlsx)', 'file_download'],
        ['rawDownload', '원본 전체 내려받기', 'file_download'],
        ['archiveIndex', '전체 시트 목록', 'table_chart'],
        ['inspectArchive', '원본 내용 점검', 'table_chart'],
        ...(canPublish() ? [['publishArchive', '직원 공용 원본 등록', 'upload_file']] : []),
      );
    const list = btn('archiveIndex', '전체 시트 (' + archive.tabs.length + ')');
    list.prepend(document.createRange().createContextualFragment(svg('table_chart')));
    $('archiveNav').prepend(list);
    const selected = book.week ? weekDays(book.week)[book.index] : month;
    if ((book.monthId || book.week) && !archive.tabs.some((t) => t.month === monthKey(selected))) {
      const latest = latestVisibleMonth();
      if (latest) {
        const hint = el('small', monthName(selected) + ' 원본 시트 없음');
        hint.className = 'missing-month';
        $('archiveNav').append(hint, btn('rawTab:' + latest.i, latest.name + ' 원본 열기'));
      }
    }
    if (archive.version) {
      const badge = el('span', '직원 공용 원본');
      badge.className = 'source-label';
      $('archiveNav').prepend(badge);
    }
  }
  if (book.week) {
    if (book.fromArchive) $('interval').textContent = '월별 셀 원문 · 주간 수정 우선';
    return;
  }
  if (book.tab == null) return;
  const tab = archive.tabs[book.tab];
  $('interval').textContent =
    (tab.hidden ? '숨김 시트 · ' : '') + '원본 사본   ·   시트 ' + (tab.i + 1) + ' / ' + archive.tabs.length;
  const bar = $('daybar');
  bar.replaceChildren();
  for (const t of archive.tabs) {
    if (t.hidden && t.i !== book.tab) continue;
    const b = btn('rawTab:' + t.i, t.name);
    if (t.i === book.tab) b.className = 'active';
    bar.append(b);
  }
  bar.classList.add('archives');
  bar.querySelector('.active')?.scrollIntoView({ inline: 'center', block: 'nearest' });
}
function archiveIndex() {
  modal('전체 시트 · ' + archive.tabs.length + '개', tabCounts(archive.tabs));
  const field = el('input');
  field.placeholder = '시트 이름 검색';
  field.ariaLabel = field.placeholder;
  const group = el('div');
  group.className = 'archive-list';
  const tools = el('div');
  tools.className = 'source-tools';
  tools.append(btn('archiveSearch', '내용·메모 검색'), btn('inspectArchive', '원본 내용 점검'));
  if (canPublish() && !archive.version) tools.append(btn('publishArchive', '직원 공용 원본 등록'));
  body.append(tools, field, group);
  field.oninput = () => {
    group.replaceChildren();
    for (const t of archive.tabs) {
      if (!t.name.replaceAll(' ', '').toLowerCase().includes(field.value.replaceAll(' ', '').toLowerCase()))
        continue;
      const b = btn('rawTab:' + t.i, t.name, null, 'line');
      if (t.hidden) b.append(el('small', '숨김'));
      if (t.i === book.tab) b.classList.add('active');
      group.append(b);
    }
    if (!group.childElementCount) group.append(el('p', '일치하는 시트가 없습니다.'));
  };
  field.oninput();
  field.focus();
}

function canPublish() {
  return (
    !demo && session?.initial.staff && session.initial.admin && Object.hasOwn(session.initial, 'workbookId')
  );
}
async function reviewArchive(publish) {
  if (!archive || (publish && !canPublish())) return;
  if (publish && live?.active) return notice('개인 초안으로 돌아간 뒤 등록하세요.');
  if (publish && archive.version)
    return notice('현재 공용 원본입니다. 파일 메뉴에서 다른 원본을 먼저 여세요.');
  const source = archive;
  const title = publish ? '직원 공용 원본 등록' : '원본 내용 점검';
  modal(title);
  const status = el('p');
  body.append(status);
  const active = () => dialog.open && status.isConnected && source === archive;
  try {
    source.stats ??= await inspectWorkbook(source, (tab) => {
      status.textContent = tab.i + 1 + ' / ' + source.tabs.length + '개 시트 확인 중';
      return active();
    });
    if (!active() || !source.stats) return;
    const summary =
      '전체 ' + source.tabs.length + '개 시트 · ' + tabCounts(source.tabs) + '\n' + totals(source.stats);
    if (!publish) {
      status.textContent =
        summary + '\n\n가져온 원본 기준입니다. 편집한 초안과 예약 신청 내역은 포함하지 않습니다.';
      const actions = el('div');
      actions.className = 'actions';
      actions.append(btn('rawDownload', '원본 전체 내려받기'), btn('archiveIndex', '시트 목록'));
      body.append(actions);
      return;
    }
    ask(
      title,
      [],
      async () => {
        if (source !== archive || live?.active) return;
        modal('공용 원본 저장 중', '완료될 때까지 창을 닫지 마세요.');
        try {
          const result = await session.call('workbookPublish', {
            expected: session.initial.workbookId,
            base64: toBase64(source.bytes),
          });
          source.version = session.initial.workbookId = result.workbookId;
          const url = new URL(location.href);
          url.searchParams.delete('personal');
          window.history.replaceState(window.history.state, '', url);
          if (dialog.open) dialog.close();
          archiveControls();
          notice('공용 원본을 등록했습니다. 직원이 시트형을 다시 열면 불러옵니다.');
        } catch (err) {
          modal('공용 원본을 등록하지 못했습니다', err.message);
        }
      },
      '직원에게 공유',
      summary +
        '\n\n숨김 시트와 메모를 포함한 원본 파일 전체를 서버에 저장합니다. 모든 활성 직원이 열고 내려받을 수 있습니다. 개인 초안과 공동 편집 변경은 포함하지 않습니다.\n' +
        (session.initial.workbookId
          ? '기존 공용 원본을 교체합니다. 기존 편집 내용은 이전 원본과 연결된 상태로 유지됩니다.\n'
          : '') +
        '운영 예약과 구글 원본은 변경되지 않습니다.',
    );
  } catch (error) {
    if (active()) status.textContent = error.message;
  }
}

let week = getWeekId(new Date()),
  month = new Date(),
  key = rootPrefix + 'general';
const create = () => ({ title: '제목 없는 스프레드시트', sheets: [blank('시트1')], index: 0 });
let book = create(),
  saved = true;
const weekOrigins = new Map();
function initialWeek(id) {
  weekOrigins.clear();
  const tabs = [...(archive?.tabs || [])];
  for (const dt of weekDays(id))
    for (const offset of [-1, 0, 1]) {
      const m = monthKey(new Date(dt.getFullYear(), dt.getMonth() + offset, 1));
      if (!tabs.some((t) => t.month === m) && stored(prefix + 'month-' + m, true))
        tabs.push({ month: m, i: m });
    }
  if (tabs.length)
    weekBase = archiveWeek(
      id,
      tabs,
      (i) => (typeof i === 'string' ? localMonth(i) : archiveTab(i)),
      FormulaParser,
      resolveNamedTab,
      (index, address, origins) => weekOrigins.set(index + ':' + address, origins),
    );
  else {
    const sample = demo && !live?.active && !bundled && id === getWeekId(new Date());
    weekBase = { ...weeklyBook(id, sample), sample };
  }
  const overrides = stored(prefix + 'overrides-' + id, true);
  if (!overrides) {
    const legacy = stored(prefix + id, !!archive);
    if (legacy?.week === id) return legacy;
  }
  return applyOverrides(weekBase, overrides);
}
if (platform) {
  try {
    const last = JSON.parse(localStorage.getItem(prefix + 'view'));
    if (last?.week && /^\d{4}-W\d\d$/.test(last.week)) {
      week = last.week;
      month = new Date(last.month);
    }
    key = prefix + (last?.imported ? 'import' : week);
    if (last?.localMonth) openMonth(month, false);
    else book = (last?.imported && stored(key)) || initialWeek(week);
  } catch {
    saved = false;
    book = initialWeek(week);
    key = prefix + week;
  }
  setupPlatform();
  const details = btn('cellContents', '셀 내용');
  details.id = 'cell-contents';
  $('formula').append(details);
  if (staffHome && !demo) {
    const booking = btn('bookingDetails', '예약 상세 · 메모', '예약 상세');
    booking.id = 'booking-details';
    $('formula').append(booking);
  }
  if (bundled) mountArchive(archiveReader(fromBase64(bundled)));
  else if (session?.source) {
    mountArchive(session.source);
    delete session.source;
  }
  // The home iframe always supplies today's week, even on a normal login.
  // Start in the workbook and let explicit booking clicks deliver their focus message.
  if (!demo && (!embedded || (staffHome && !archive))) {
    const params = new URLSearchParams(location.search);
    const id = params.get('week'),
      day = DAYS.findIndex((d) => d.id === params.get('day'));
    if (/^20\d\d-W(?:0[1-9]|[1-4]\d|5[0-3])$/.test(id) && day >= 0) {
      week = id;
      month = weekDays(id)[day];
      book = initialWeek(id);
      book.index = day;
    }
  }
} else {
  try {
    book = JSON.parse(localStorage.getItem(key)) || book;
  } catch {
    saved = false;
  }
}
const sheet = () => book.sheets[book.index];
let pasteOnly = false;
let ws,
  sel = [0, 0, 0, 0],
  zoom = 80,
  clip,
  read,
  refreshing = false,
  toastTimer,
  brush,
  statsMode = '합계',
  filter = false;
const back = [],
  forward = [];
const first = () => addr(sel[0], sel[1]),
  cell = () => sheet().cells[first()] || {};
const meta = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
function latestVisibleMonth() {
  return archive.tabs.filter((t) => t.month && !t.hidden).sort((a, b) => b.month.localeCompare(a.month))[0];
}
function referenceSheet() {
  let reference;
  if (archive && (book.week || (book.monthId && book.tab == null))) {
    const date = book.week ? weekDays(book.week)[book.index] : month;
    const source = archive.tabs.find((t) => !t.hidden && t.month === monthKey(date)) || latestVisibleMonth();
    if (source) reference = archiveTab(source.i);
  }
  return reference;
}
function completionCandidates() {
  return buildCandidates(book, first(), referenceSheet());
}
const completion = attachCompletion({
  grid,
  formulaBar: input,
  preference: rootPrefix + 'autocomplete',
  makeCandidates: completionCandidates,
  commit(field) {
    if (field === input) input.blur();
    else if (ws?.edition) ws.closeEditor(ws.edition[0], true);
    focusGrid();
  },
});
function notice(text, review) {
  clearTimeout(toastTimer);
  const toast = $('toast');
  toast.textContent = text;
  if (review) {
    const check = el('button', '신청 시간 확인');
    check.type = 'button';
    check.onclick = () => {
      toast.hidden = true;
      review();
    };
    toast.append(check);
  }
  toast.hidden = false;
  toastTimer = setTimeout(() => (toast.hidden = true), review ? 7500 : 3800);
}
function persist(before) {
  if (live?.active) {
    if (before) {
      const changes = {};
      for (const [i, s] of book.sheets.entries()) {
        if (same(before.sheets[i], s)) continue;
        const original = book.week
          ? weekBase.sheets[i]
          : book.tab != null
            ? baseTab(book.tab)
            : template(book.monthId);
        changes[pageId(book, i)] = delta(original, s);
      }
      live.stage(changes);
    }
    live.update();
    return;
  }
  try {
    if (platform) {
      if (book.week && week !== book.week) {
        week = book.week;
        month = weekDays(week)[3];
      }
      key = prefix + (book.week || 'import');
      localStorage.setItem(
        prefix + 'view',
        JSON.stringify({
          week,
          month: month.getTime(),
          imported: !book.week,
          localMonth: !!book.monthId && book.tab == null,
          tab: book.tab,
          weekly: !!book.week,
          index: book.index,
        }),
      );
    }
    if (archive && book.tab != null) {
      const changes = delta(baseTab(book.tab), sheet());
      const k = prefix + 'tab-' + book.tab;
      if (Object.keys(changes).length) localStorage.setItem(k, pack(changes));
      else localStorage.removeItem(k);
    } else if (book.monthId) {
      localStorage.setItem(prefix + 'month-' + book.monthId, pack(delta(template(book.monthId), sheet())));
    } else if (platform && book.week && weekBase?.week === book.week) {
      const changes = weeklyOverrides(weekBase, book);
      const k = prefix + 'overrides-' + book.week;
      if (changes.some((d) => Object.keys(d).length)) localStorage.setItem(k, pack(changes));
      else localStorage.removeItem(k);
      localStorage.removeItem(key);
    } else localStorage.setItem(key, JSON.stringify(book));
    saved = true;
  } catch {
    saved = false;
    notice('기기 저장 공간이 부족합니다. 파일로 다운로드해 주세요.');
  }
  if (platform) statusText(book, saved);
  const local = $('document-actions').querySelector('.local');
  local.textContent = saved ? '로컬' : '미저장';
  local.title = saved ? '이 브라우저에 자동 저장됨' : '저장되지 않음 · 파일을 다운로드하세요';
  document.title = book.title + ' · Open Schedule v2';
}
function change(label, mutate, redraw = true) {
  const before = JSON.stringify(book);
  const current = sheet(),
    selection = [...sel];
  const previous = book.week || book.monthId ? JSON.parse(before) : null;
  try {
    mutate();
    if (previous && sheet() === current)
      colorEdits(book, previous.sheets[previous.index].cells, locations, referenceSheet);
  } catch (err) {
    book = JSON.parse(before);
    render();
    notice(err.message);
    return;
  }
  if (before === JSON.stringify(book)) return;
  back.push({ label, before, sel: selection, time: new Date() });
  while (back.length > 60 || (back.reduce((n, h) => n + h.before.length, 0) > 12000000 && back.length > 1))
    back.shift();
  forward.length = 0;
  persist(live?.active ? (previous ?? JSON.parse(before)) : null);
  if (redraw) render();
  else {
    paint();
    syncSelection();
  }
}
function history(redo = false) {
  const from = redo ? forward : back,
    target = redo ? back : forward;
  const entry = from.pop();
  if (!entry) return notice(redo ? '다시 실행할 작업이 없습니다.' : '실행 취소할 작업이 없습니다.');
  target.push({ ...entry, before: JSON.stringify(book), sel: [...sel] });
  sel = entry.sel;
  const prior = book;
  book = JSON.parse(entry.before);
  persist(prior);
  render();
}
function focusGrid() {
  if (dialog.open || $('staffDialog')?.open || !ws) return;
  jspreadsheet.current = ws;
  grid.focus({ preventScroll: true });
}
function select(rect, scroll = false) {
  if (!ws) return;
  sel = rect;
  focusGrid();
  ws.updateSelectionFromCoords(...rect);
  if (scroll) ws.records[rect[1]][rect[0]].element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function go(value) {
  const pair = value.toUpperCase().trim().split(':');
  const [x, y] = coords(pair[0]),
    [r, b] = coords(pair[1] || pair[0]);
  if (pair.length > 2 || Math.max(x, r) >= sheet().cols || Math.max(y, b) >= sheet().rows)
    throw Error('현재 시트 범위 밖입니다.');
  select([Math.min(x, r), Math.min(y, b), Math.max(x, r), Math.max(y, b)], true);
}
function sourcesForSelection() {
  if (!book.week || !sel[0] || !sel[1]) return [];
  const [x, y] = sel;
  const items = new Map();
  for (let row = y; row <= sel[3]; row++) {
    const sourceKey = addr(x, row % 2 ? row : row - 1);
    for (const origin of weekOrigins.get(book.index + ':' + sourceKey) || [])
      items.set(origin.tab + ':' + origin.address, origin);
  }
  return [...items.values()];
}

function cellContents() {
  const origins = sourcesForSelection();
  modal(origins.length ? '월별 시트 원문' : '셀 내용');
  const group = el('div');
  group.className = 'cell-origins';
  const current = cell();
  const entries = origins.length
    ? origins
    : [{ name: sheet().name, address: first(), text: current.v, note: current.note }];
  for (const item of entries) {
    const card = el('section');
    card.append(el('strong', item.name + ' · ' + item.address), el('p', item.text || ''));
    if (item.note) card.append(el('small', '메모\n' + item.note));
    if (origins.length) {
      const link = el('button', '월별 시트에서 열기');
      link.onclick = () => {
        dialog.close();
        if (typeof item.tab === 'number') openArchiveTab(item.tab);
        else openMonth(new Date(item.tab + '-01T00:00:00'));
        go(item.address);
      };
      card.append(link);
    }
    group.append(card);
  }
  body.append(group);
}
function syncSelection() {
  live?.selection();
  const [x, y, r, b] = sel,
    cur = cell();
  const start = addr(x, y),
    end = addr(r, b);
  if ($('toast').firstElementChild) $('toast').hidden = true;
  input.readOnly = isHeader(book, x, y);
  if (platform) {
    const s = sheet();
    $('location').textContent =
      book.week && x && y
        ? s.cells[addr(x, 0)]?.v +
          ' · ' +
          s.cells[addr(0, y)]?.v +
          ' – ' +
          (s.cells[addr(0, b + 1)]?.v || '22:00')
        : '';
  }
  const slot = locations?.get(start);
  if (slot && book.monthId) {
    const day = { mon: '월', tue: '화', wed: '수', thu: '목', fri: '금', sat: '토', sun: '일' }[slot.dayId];
    const time = interval(book, locations, sel);
    $('location').textContent = [day + '요일', slot.room, time?.label || slot.hour, slot.department]
      .filter(Boolean)
      .join(' · ');
  }
  if (platform) {
    const booking = $('booking-details');
    if (booking) {
      booking.hidden = !slot && !(book.week && x && y);
      const status = ws?.records[y]?.[x]?.element.dataset.booking;
      booking.textContent = status?.includes('메모') ? '예약 메모' : '예약 상세';
      booking.title = status || '예약 상세 · 메모';
    }
    const details = $('cell-contents'),
      sourceCount = sourcesForSelection().length;
    details.hidden = !sourceCount && !cur.v && !cur.note;
    details.textContent = sourceCount ? '원문 ' + sourceCount : '셀 내용';
    details.ariaLabel = details.title = sourceCount ? '월별 시트 원문 보기' : '셀 내용과 메모 보기';
  }
  positionHandle(ws, sel, zoom, !!(slot || (book.week && x && y)));
  address.value = start + (start === end ? '' : ':' + end);
  if (document.activeElement !== input) input.value = cur.v || '';
  for (const key of ['bold', 'italic', 'strike', 'underline']) buttons[key].ariaPressed = String(!!cur[key]);
  buttons.fonts.firstChild.nodeValue = cur.font || (book.week ? 'Roboto' : 'Arial');
  buttons.sizes.textContent = cur.size || (book.week ? 10 : 11);
  buttons.fill.firstChild.style.borderColor = cur.fill || '#fff';
  buttons.color.firstChild.style.borderColor = cur.color || '#000';
  buttons.join.disabled = start === end;
  buttons.join.classList.toggle('active', !!sheet().merges[start]);
  buttons.brush.classList.toggle('active', !!brush);
  const stats = $('stat');
  stats.textContent = '';
  if (start !== end && read) {
    const results = rangeStats(sheet(), sel, read);
    if (results.개수) {
      const key = Object.hasOwn(results, statsMode) ? statsMode : '개수';
      const summary = btn('statistics', '선택 영역 통계');
      summary.textContent =
        key + '  ' + results[key].toLocaleString('ko-KR', { maximumFractionDigits: 8 }) + ' ▾';
      stats.append(summary);
    }
  }
}
let staffRequests = [],
  bookings;
function markRequests(rows = staffRequests) {
  staffRequests = rows;
  if (!ws) return;
  for (const td of grid.querySelectorAll('[data-request-count]')) delete td.dataset.requestCount;
  if (!book.week && !book.monthId) return;
  const marked = new Map();
  const date = book.week ? formatIsoDate(weekDays(book.week)[book.index]) : '';
  for (const row of rows) {
    if (row.status !== 'pending') continue;
    let key;
    if (book.week) {
      if (date !== row.on_date) continue;
      const x = ALL_ROOMS.indexOf(row.room) + 1,
        y = HOURS.indexOf(row.hour) * 2 + 1;
      if (x < 1 || y < 1) continue;
      key = mergeKeys(sheet(), [x, y, x, y])[0] || addr(x, y);
    } else {
      if (!row.on_date.startsWith(book.monthId + '-')) continue;
      const day = DAYS[(new Date(row.on_date + 'T12:00:00').getDay() + 6) % 7].id;
      for (const [k, pos] of locations)
        if (pos.dayId === day && pos.room === row.room && pos.hour === row.hour) {
          const [x, y] = coords(k);
          key = mergeKeys(sheet(), [x, y, x, y])[0] || k;
          break;
        }
    }
    if (key) marked.set(key, (marked.get(key) || 0) + 1);
  }
  for (const [key, n] of marked) {
    const [x, y] = coords(key);
    ws.records[y][x].element.dataset.requestCount = n;
  }
}
function paint() {
  read = calculate(
    book.sheets,
    FormulaParser,
    book.monthId || book.tab != null ? resolveNamedTab : undefined,
  );
  monthlyPlan = null;
  locations = new Map();
  if (book.monthId) {
    monthlyPlan = preview(sheet(), read, (x, y, slot) => locations.set(addr(x, y), slot));
    const p = monthlyPlan;
    $('interval').textContent =
      '자동 입력 · 정규 ' +
      (p.commonSchedules.length + p.weekendRegular.length) +
      '건 · 날짜 지정 ' +
      p.datedReservations.length +
      '칸 · 부서 관리 ' +
      p.deptManagedSlots.length +
      '건';
  }
  const base = book.tab != null ? baseTab(book.tab) : null;
  for (const [k, c] of Object.entries(sheet().cells)) {
    const [x, y] = coords(k);
    const td = ws.records[y][x].element;
    if (+td.dataset.x !== x || +td.dataset.y !== y || td.classList.contains('editor')) continue;
    const value = read(sheet(), x, y);
    const original = base?.cells[k];
    const unchanged = original?.v != null && original.v === c.v;
    // Preserve text such as "1.00" exactly. Arithmetic still uses numeric values.
    const text =
      unchanged && !c.v.startsWith('=') && !c.number && c.decimals == null ? c.v : format(value, c);
    paintText(td, text, c, original, unchanged && originalRuns(base, k));
    const st = td.style;
    st.backgroundColor = c.fill || '';
    st.color = unchanged ? visibleInk(c.color, c.fill) : c.color || '';
    st.fontWeight = c.bold ? 'bold' : '';
    st.fontStyle = c.italic ? 'italic' : '';
    st.writingMode = c.rotate ? 'vertical-rl' : '';
    st.fontFamily = c.font || '';
    st.fontSize = c.size ? c.size + 'pt' : '';
    st.textDecoration = [c.strike ? 'line-through' : '', c.underline ? 'underline' : ''].join(' ').trim();
    st.textAlign =
      book.tab != null && td.colSpan > 10 && c.align === 'center'
        ? 'left'
        : c.align || (typeof value === 'number' ? 'right' : 'left');
    st.verticalAlign = c.vertical || (book.week ? 'middle' : 'bottom');
    const wrap = c.wrap || (unchanged && !original.wrap) || (book.tab != null && c.v?.includes('\n'));
    st.whiteSpace = wrap ? 'pre-wrap' : 'pre';
    st.overflowWrap = wrap ? 'anywhere' : 'normal';
    if (c.border) st.setProperty('--br', c.border === 'all' ? 'inset 0 0 0 1px #333' : 'inset 0 -1px #333');
    if (c.options?.length) td.dataset.options = '';
    if (c.note) {
      td.dataset.note = '';
      td.title = c.note;
    }
  }
  if (staffRequests.length) markRequests();
  if (bookings) showBookings(book, ws, bookings);
  finder.refresh();
  discussion?.paint();
}
function render(reset = false) {
  completion.close();
  refreshing = true;
  const s = sheet();
  const [left, top] = ws && !reset ? [ws.content.scrollLeft, ws.content.scrollTop] : [0, 0];
  if (book.week && (reset || (!sel[0] && !sel[1]))) sel = [1, 1, 1, 1];
  if ((reset && !book.week) || sel[2] >= s.cols || sel[3] >= s.rows) sel = [0, 0, 0, 0];
  if (ws) {
    jspreadsheet.current = null;
    jspreadsheet.destroy(grid, true);
    grid.replaceChildren();
    delete grid.tabs;
  }
  const data = Array.from({ length: s.rows }, () => Array(s.cols).fill(''));
  for (const [key, c] of Object.entries(s.cells)) {
    const [x, y] = coords(key);
    data[y][x] = c.v || '';
  }
  const columns = Array.from({ length: s.cols }, (_, x) => ({
    title: letter(x),
    type: 'text',
    width: s.widths[x] || 100,
    align: 'left',
  }));
  const changed = (inst, changes) => {
    if (refreshing || inst !== ws) return;
    change(
      '셀 수정',
      () => {
        for (const { x, y, value } of changes) {
          const td = inst.records[y][x].element;
          if (+td.dataset.x !== +x || +td.dataset.y !== +y) continue;
          if (isHeader(book, +x, +y)) continue;
          const k = addr(+x, +y);
          if (s.cells[k]?.autoFill) {
            td.style.backgroundColor = '';
            if (s.cells[k].autoInk) td.style.color = '';
          }
          setCell(s, k, { ...s.cells[k], v: String(value ?? '') });
        }
      },
      false,
    );
    queueMicrotask(() => {
      if (inst === ws) {
        paint();
        syncSelection();
      }
    });
  };
  // Suppress layout during Jspreadsheet's per-merge selections. Monthly
  // timetables can have more than two thousand spans.
  grid.hidden = true;
  try {
    [ws] = jspreadsheet(grid, {
      worksheets: [
        {
          data,
          columns,
          worksheetName: 'Sheet1',
          mergeCells: structuredClone(s.merges),
          wordWrap: true,
          defaultRowHeight: 21,
          allowInsertColumn: false,
          allowInsertRow: false,
          allowDeleteRow: false,
          allowDeleteColumn: false,
          columnSorting: false,
          columnDrag: false,
          rowDrag: false,
          columnResize: true,
          rowResize: true,
          secureFormulas: false,
          tableOverflow: true,
          tableWidth: '100%',
          tableHeight: '100%',
          selectionCopy: true,
        },
      ],
      parseHTML: false,
      parseFormulas: false,
      tabs: false,
      toolbar: false,
      contextMenu: () => false,
      onselection(inst, x, y, r, b) {
        if (refreshing || inst !== ws) return;
        sel = [x, y, r, b].map(Number);
        syncSelection();
      },
      onafterchanges: changed,
      onresizecolumn(inst, x, w) {
        if (!refreshing) change('열 너비 조정', () => (s.widths[x] = parseInt(w)), false);
      },
      onresizerow(inst, y, h) {
        if (!refreshing) change('행 높이 조정', () => (s.heights[y] = parseInt(h)), false);
      },
      oncreateeditor(inst, td) {
        const area = td.querySelector('textarea');
        if (area) {
          area.setAttribute('aria-label', '셀 편집');
          queueMicrotask(() => live?.selection());
          area.addEventListener('input', () => {
            input.value = area.value;
          });
        }
      },
      oneditionend() {
        queueMicrotask(syncSelection);
      },
    });
  } finally {
    grid.hidden = false;
  }
  ws.colgroupContainer.firstChild.width = 45;
  for (const [y, h] of Object.entries(s.heights)) ws.rows[y].element.style.height = h + 'px';
  ws.content.style.boxShadow = 'none';
  ws.content.style.zoom = zoom + '%';
  filter = false;
  ws.table.ariaLabel = s.name;
  ws.table.classList.toggle('weekly', !!book.week);
  ws.table.classList.toggle('monthly', book.tab != null);
  if (book.week) {
    ws.records.forEach((row, y) =>
      row.forEach(({ element }, x) => {
        if (isHeader(book, x, y)) element.classList.add('readonly');
      }),
    );
  }
  $('title').value = book.title;
  resizeTitle();
  $('document-actions').querySelector('[data-do=star]').classList.toggle('starred', !!book.star);
  refreshTabs();
  paint();
  refreshing = false;
  select(sel);
  ws.content.scrollLeft = left;
  ws.content.scrollTop = top;
  if (finder.visible) finder.refresh();
  live?.update();
}
function resizeTitle() {
  $('measure').textContent = $('title').value || '제목 없음';
  $('title').style.width = $('measure').offsetWidth + 4 + 'px';
}
function apply(label, fn) {
  change(label, () =>
    each(sel, (k, x, y) => {
      if (!isHeader(book, x, y)) setCell(sheet(), k, fn({ ...sheet().cells[k] }, k));
    }),
  );
}
const toggle = (prop) => {
  const next = !cell()[prop];
  apply('서식 변경', (c) => ({ ...c, [prop]: next }));
};
const style = (prop, value) =>
  apply('서식 변경', (c) => {
    if (prop === 'fill') clearAutomaticFill(c);
    if (prop === 'color') delete c.autoInk;
    return { ...c, [prop]: value };
  });
function source() {
  visibleAnchors(sheet(), sel);
  const cells = {},
    merges = {};
  each(sel, (k) => {
    if (sheet().cells[k]) cells[k] = sheet().cells[k];
    if (sheet().merges[k]) merges[k] = sheet().merges[k];
  });
  const values = {};
  each(sel, (k, x, y) => {
    if (cells[k]?.v) values[k] = { v: String(read(sheet(), x, y) ?? '') };
  });
  return structuredClone({
    width: sel[2] - sel[0] + 1,
    height: sel[3] - sel[1] + 1,
    display: values,
    text: asTSV(sheet(), sel),
    values: asTSV({ cells: values }, sel),
    cells,
    merges,
    x: sel[0],
    y: sel[1],
  });
}
function copy(cut = false, event) {
  if (cut && isHeader(book, ...sel)) return notice('시간과 공간 이름은 고정되어 있습니다.');
  const value = source();
  value.cut = cut;
  const startSheet = sheet(),
    selection = sel.join();
  const done = () => {
    clip = value;
    if (cut && (startSheet !== sheet() || selection !== sel.join()))
      return notice('선택이 변경되어 복사만 했습니다.');
    if (cut)
      change('잘라내기', () =>
        each(sel, (k) => {
          delete sheet().cells[k];
          delete sheet().merges[k];
        }),
      );
    else notice('복사했습니다.');
  };
  if (event) {
    event.clipboardData.setData('text/plain', value.values);
    event.clipboardData.setData('text/html', toTable(value));
    event.preventDefault();
    done();
  } else if (navigator.clipboard?.writeText)
    navigator.clipboard
      .writeText(value.values)
      .then(done)
      .catch(() => notice('복사 단축키를 사용하세요. ' + meta + 'C'));
  else notice('복사 단축키를 사용하세요. ' + meta + 'C');
}
function insertText(text, mode = 'all', html = '') {
  if (isHeader(book, ...sel)) return notice('시간표의 빈칸에서 붙여넣으세요.');
  const s = sheet();
  const local = clip && (clip.values === text || clip.text === text);
  let from = local ? clip : mode !== 'values' && html ? fromTable(html) : null;
  if (mode !== 'all' && mode !== 'values' && !from) return notice('편집기에서 범위를 먼저 복사하세요.');
  if (mode === 'transpose') {
    from = transpose(from);
    mode = 'all';
  }
  if (from) text = mode === 'values' ? from.values : from.text;
  change('붙여넣기', () => {
    sel = paste(s, sel, text, from, mode);
    if (local && from?.cut) clip = null;
  });
}
function refreshTabs() {
  if (platform) {
    $('daybar').classList.remove('archives');
    renderDates(month, week, book, saved);
    if (staffHome && book.week)
      parent.postMessage(
        { type: 'staff-sheet:date', week: book.week, day: DAYS[book.index].id },
        location.origin,
      );
    else if (staffHome)
      parent.postMessage({ type: 'staff-sheet:month', month: book.monthId }, location.origin);
    archiveControls();
    return;
  }
  const tabs = $('tabs');
  tabs.replaceChildren();
  book.sheets.forEach((s, i) => {
    const b = btn('tab:' + i, s.name);
    b.classList.toggle('active', i === book.index);
    b.append(el('i'));
    b.ondblclick = () => run('renameSheet');
    b.oncontextmenu = (e) => {
      e.preventDefault();
      switchTab(i);
      showList('tabMenu', $('tabs').children[i]);
    };
    tabs.append(b);
  });
  tabs.children[book.index].scrollIntoView({ inline: 'nearest', block: 'nearest' });
}
function switchTab(i) {
  if (!book.sheets[i]) return;
  book.index = i;
  filter = false;
  persist();
  render(true);
}
function unique(name) {
  let n = name,
    i = 1;
  while (book.sheets.some((s) => s.name === n)) n = name.slice(0, 26) + ' ' + ++i;
  return n;
}
function addSheet(page) {
  change('시트 추가', () => {
    page.name = unique(page.name);
    book.sheets.splice(++book.index, 0, page);
    sel = [0, 0, 0, 0];
  });
  ws.content.scrollTo(0, 0);
}
function menuClose() {
  popup.hidden = true;
  document.querySelectorAll('.open').forEach((b) => b.classList.remove('open'));
}
function show(anchor, cls = 'menu') {
  const rect = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor;
  popup.className = cls;
  popup.hidden = false;
  popup.style.top = '0';
  popup.style.left = '0';
  popup.style.left = Math.max(4, Math.min(rect.left, innerWidth - popup.offsetWidth - 6)) + 'px';
  popup.style.top =
    (rect.bottom + popup.offsetHeight > innerHeight - 5
      ? Math.max(5, rect.top - popup.offsetHeight)
      : rect.bottom + 2) + 'px';
  anchor.classList?.add('open');
}
function showList(name, anchor) {
  const items = typeof lists[name] === 'function' ? lists[name]() : lists[name];
  popup.replaceChildren();
  for (const item of items) {
    if (!item) {
      popup.append(el('hr'));
      continue;
    }
    const [action, title, ic, shortcut] = item;
    const b = btn(
      action,
      action === 'autocomplete' ? title + (completion.enabled ? ' 끄기' : ' 켜기') : title,
    );
    if (action === 'note' && cell().note) {
      b.textContent = '메모 수정';
      b.ariaLabel = b.title = '메모 수정';
    }
    if (ic) b.prepend(document.createRange().createContextualFragment(svg(ic)));
    if (shortcut) b.append(el('small', shortcut));
    popup.append(b);
  }
  show(
    anchor,
    ['fonts', 'sizes', 'zooms', 'horizontal', 'vertical', 'borders', 'number', 'joins'].includes(name)
      ? 'compact'
      : 'menu',
  );
}
function modal(title, text = '') {
  menuClose();
  $('dialog-title').replaceChildren(el('span', title), icon('dismiss', '닫기', 'close'));
  body.replaceChildren(document.createTextNode(text));
  if (!dialog.open) dialog.showModal();
}
function ask(title, fields, submit, ok = '확인', lead = '') {
  modal(title, lead);
  const form = el('form');
  const inputs = fields.map(([name, value, area]) => {
    const f = el(area ? 'textarea' : 'input');
    f.placeholder = name;
    f.ariaLabel = name;
    f.value = value;
    if (area) f.rows = 4;
    form.append(f);
    return f;
  });
  const actions = el('div');
  actions.className = 'actions';
  const cancel = btn('dismiss', '취소');
  cancel.type = 'button';
  const confirm = el('button', ok);
  confirm.className = 'primary';
  confirm.type = 'submit';
  actions.append(cancel, confirm);
  form.append(actions);
  body.append(form);
  form.onsubmit = (e) => {
    e.preventDefault();
    dialog.close();
    try {
      submit(...inputs.map((f) => f.value));
    } catch (error) {
      notice(error.message);
    }
  };
  inputs[0]?.focus();
  inputs[0]?.select();
}
function swatches(prop, anchor) {
  const colors = (
    '000000 434343 666666 999999 b7b7b7 cccccc d9d9d9 efefef f3f3f3 ffffff ' +
    '980000 ff0000 ff9900 ffff00 00ff00 00ffff 4a86e8 0000ff 9900ff ff00ff ' +
    'e6b8af f4cccc fce5cd fff2cc d9ead3 d0e0e3 c9daf8 cfe2f3 d9d2e9 ead1dc ' +
    'dd7e6b ea9999 f9cb9c ffe599 b6d7a8 a2c4c9 a4c2f4 9fc5e8 b4a7d6 d5a6bd ' +
    'cc4125 e06666 f6b26b ffd966 93c47d 76a5af 6d9eeb 6fa8dc 8e7cc3 c27ba0 ' +
    'a61c00 cc0000 e69138 f1c232 6aa84f 45818e 3c78d8 3d85c6 674ea7 a64d79 ' +
    '85200c 990000 b45f06 bf9000 38761d 134f5c 1155cc 0b5394 351c75 741b47 ' +
    '5b0f00 660000 783f04 7f6000 274e13 0c343d 1c4587 073763 20124d 4c1130 ' +
    'ffe6dd ffb7d5 ffcc00 0066cc'
  ).split(' ');
  const group = el('div');
  group.className = 'swatches';
  colors.forEach((value) => {
    const b = btn(prop + ':#' + value, '#' + value);
    b.replaceChildren();
    b.style.backgroundColor = '#' + value;
    group.append(b);
  });
  const label = el('label', '맞춤');
  label.className = 'custom';
  const picker = el('input');
  picker.type = 'color';
  picker.value = cell()[prop] || '#ffffff';
  picker.onchange = () => {
    menuClose();
    style(prop, picker.value);
  };
  label.append(picker);
  popup.replaceChildren(btn(prop + ':', '재설정'), group, label);
  show(anchor, 'palette');
}

const buttons = {};
let menus = ['파일', '수정', '보기', '삽입', '서식', '데이터', '도구', '확장 프로그램', '도움말'];
const lists = {
  파일: [
    ['new', '새 스프레드시트', 'note_add'],
    ['open', '열기 (.xlsx)', 'folder_open', meta + 'O'],
    ['download', '다운로드 (.xlsx)', 'file_download'],
    null,
    ['rename', '이름 바꾸기', 'drive_file_move'],
    ['save', '저장 상태 확인', 'cloud_done', meta + 'S'],
    ['print', '인쇄', 'print', meta + 'P'],
  ],
  수정: [
    ['undo', '실행취소', 'undo', meta + 'Z'],
    ['redo', '재실행', 'redo', meta + 'Y'],
    null,
    ['cut', '잘라내기', 'content_cut', meta + 'X'],
    ['copy', '복사', 'content_copy', meta + 'C'],
    ['paste', '붙여넣기', 'content_paste', meta + 'V'],
    ['pasteValues', '값만 붙여넣기', 'content_paste_go', meta + 'Shift+V'],
    null,
    ['clear', '값 삭제', 'delete_outline', 'Delete'],
    ['reset', '모두 지우기', 'format_clear'],
    null,
    ['replace', '찾기 및 바꾸기', 'find_replace', meta + 'Shift+H'],
  ],
  보기: [
    ['grid', '눈금선 전환', 'grid_on'],
    ['formulaBar', '수식 입력줄 전환', 'functions'],
    ['collapse', '메뉴 숨기기 / 표시', 'keyboard_arrow_up'],
    ['full', '전체 화면', 'fullscreen'],
  ],
  삽입: [
    ['row', '위에 행 1개 삽입', 'table_rows'],
    ['column', '왼쪽에 열 1개 삽입', 'view_column'],
    ['add', '시트', 'add_box'],
    null,
    ['link', '링크 삽입', 'insert_link'],
    ['note', '메모 삽입', 'add_comment'],
    ['sum', '합계 함수', 'functions'],
  ],
  서식: [
    ['bold', '굵게', 'format_bold', meta + 'B'],
    ['italic', '기울임꼴', 'format_italic', meta + 'I'],
    ['underline', '밑줄', 'format_underlined', meta + 'U'],
    ['strike', '취소선', 'strikethrough_s'],
    null,
    ['fill', '채우기 색상', 'format_color_fill'],
    ['join', '셀 병합 / 해제', 'merge_type'],
    ['wrap', '텍스트 줄바꿈', 'wrap_text'],
    ['formatClear', '서식 지우기', 'format_clear'],
  ],
  데이터: [
    ['ascending', '범위 정렬 (A → Z)', 'sort_by_alpha'],
    ['descending', '범위 정렬 (Z → A)', 'sort_by_alpha'],
    ['filter', '선택한 열 필터', 'filter_alt'],
    ['trim', '공백 삭제', 'format_clear'],
  ],
  도구: [
    ['autocomplete', '자동완성', 'keyboard'],
    ['search', '시트에서 찾기', 'search', meta + 'F'],
    ['replace', '찾기 및 바꾸기', 'find_replace'],
    ['goto', '범위로 이동', 'grid_on'],
    ['notes', '메모 목록', 'comment'],
  ],
  '확장 프로그램': [
    ['template', '유스나루 월별 시간표 추가', 'table_chart'],
    ['example', '예시 시간표 추가', 'note_add'],
    ['preview', '예약 시스템에서 미리보기', 'visibility'],
  ],
  도움말: [
    ['shortcut', '단축키 안내', 'keyboard'],
    ['info', 'Open Schedule v2 정보', 'help_outline'],
  ],
  tabMenu: [
    ['renameSheet', '이름 바꾸기'],
    ['dup', '복제'],
    ['leftTab', '왼쪽으로 이동'],
    ['rightTab', '오른쪽으로 이동'],
    null,
    ['deleteSheet', '삭제'],
  ],
  allTabs: () => book.sheets.map((s, i) => ['tab:' + i, s.name, i === book.index ? 'check' : 'table_chart']),
  fonts: fonts.map((f) => ['font:' + f, f]),
  sizes: [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48].map((n) => ['size:' + n, String(n)]),
  zooms: [50, 75, 80, 90, 100, 110, 125, 150, 200].map((n) => ['zoom:' + n, n + '%']),
  number: [
    ['num:', '자동'],
    ['num:plain', '숫자'],
    ['won', '통화'],
    ['percent', '백분율'],
  ],
  borders: [
    ['border:all', '모든 테두리', 'border_all'],
    ['border:bottom', '아래쪽 테두리', 'vertical_align_bottom'],
    ['border:', '테두리 지우기', 'border_clear'],
  ],
  joins: [
    ['merge', '셀 병합'],
    ['unmerge', '병합 해제'],
  ],
  horizontal: [
    ['align:left', '왼쪽', 'format_align_left'],
    ['align:center', '가운데', 'format_align_center'],
    ['align:right', '오른쪽', 'format_align_right'],
  ],
  vertical: [
    ['vertical:top', '위쪽', 'vertical_align_top'],
    ['vertical:middle', '가운데', 'vertical_align_center'],
    ['vertical:bottom', '아래쪽', 'vertical_align_bottom'],
  ],
  functions: ['SUM', 'AVERAGE', 'COUNT', 'MAX', 'MIN'].map((f) => ['func:' + f, f, 'functions']),
  context: [
    ['cut', '잘라내기', 'content_cut', meta + 'X'],
    ['copy', '복사', 'content_copy', meta + 'C'],
    ['paste', '붙여넣기', 'content_paste', meta + 'V'],
    null,
    ['row', '위에 행 삽입', 'table_rows'],
    ['column', '왼쪽에 열 삽입', 'view_column'],
    ['delRow', '행 삭제', 'delete_outline'],
    ['delCol', '열 삭제', 'delete_outline'],
    null,
    ['join', '셀 병합 / 해제', 'merge_type'],
    ['note', '메모 삽입', 'add_comment'],
    ['clear', '값 삭제', 'delete_outline'],
  ],
};
function initTools() {
  menus = editingMenu(lists, meta, platform);
  if (platform) {
    $('platform-title').querySelector('[data-do=파일]').remove();
    $('tools').before($('menu'));
  }
  menus.forEach((name) => $('menu').append(btn(name, name)));
  if (platform) {
    const comments = btn('comments', '시트 댓글');
    comments.id = 'discussion-count';
    $('menu').append(btn('commands', '메뉴 검색', svg('search') + '메뉴 검색'), comments);
  }
  $('document-actions').append(
    btn('info', '로컬', null, 'local'),
    icon('star', '별표 표시', 'star_border'),
    icon('open', '파일 열기', 'drive_file_move'),
    icon('save', '저장 상태', 'cloud_done'),
  );
  $('user').append(
    icon('history', '이번 세션의 변경 내역', 'history'),
    icon('notes', '메모 열기', 'comment'),
    drop('meet', '화상 회의 열기', 'videocam'),
    btn('share', '공유', svg('lock') + '공유<span><i></i></span>', 'share'),
    btn('info', '관리자 · 로컬 편집기', '관', 'profile'),
  );
  let parts = [
    tool('commands', '메뉴 검색', 'search'),
    tool('undo', '실행취소', 'undo'),
    tool('redo', '재실행', 'redo'),
    tool('print', '인쇄', 'print'),
    tool('brush', '서식 복사', 'format_paint'),
    btn('zooms', '확대/축소', zoom + '%<i></i>'),
    sep(),
    btn('won', '통화 형식', '₩', 'small'),
    btn('percent', '백분율 형식', '%', 'small'),
    btn('less', '소수 자릿수 줄이기', '.0<sub>←</sub>', 'small'),
    btn('plus', '소수 자릿수 늘리기', '.00<sub>→</sub>', 'small'),
    btn('number', '표시 형식 더보기', '123', 'small'),
    sep(),
    btn('fonts', '글꼴', 'Arial<i></i>'),
    sep(),
    icon('smaller', '글꼴 크기 줄이기', 'remove', 'near'),
    btn('sizes', '글꼴 크기', '10', 'size'),
    icon('larger', '글꼴 크기 늘리기', 'add', 'near'),
    sep(),
    tool('bold', '굵게', 'format_bold'),
    tool('italic', '기울임꼴', 'format_italic'),
    tool('strike', '취소선', 'strikethrough_s'),
    btn('color', '텍스트 색상', '<span class="ink">' + svg('format_color_text') + '</span>'),
    sep(),
    btn('fill', '채우기 색상', '<span class="ink">' + svg('format_color_fill') + '</span>'),
    tool('borders', '테두리', 'border_all'),
    drop('join', '셀 병합 / 해제', 'merge_type'),
    sep(),
    drop('horizontal', '가로 정렬', 'format_align_left'),
    drop('vertical', '세로 정렬', 'vertical_align_bottom'),
    drop('wrap', '텍스트 줄바꿈', 'wrap_text'),
    drop('rotate', '텍스트 회전', 'text_rotation_none'),
    sep(),
    tool('link', '링크 삽입', 'insert_link'),
    tool('note', '메모 삽입', 'add_comment'),
    tool('filter', '필터', 'filter_alt'),
    tool('functions', '함수', 'functions'),
    tool('underline', '밑줄', 'format_underlined'),
    tool('formatClear', '서식 지우기', 'format_clear'),
  ];
  if (platform) {
    const actions = Object.fromEntries(
      Object.values(lists)
        .filter(Array.isArray)
        .flat()
        .filter(Boolean)
        .map((a) => [a[0], a]),
    );
    lists['파일'] = platformMenus.file.map((id) => actions[id]);
    if (embedded && !staffHome)
      lists['파일'].unshift(['fromAdmin', '기존 주간 예약 불러오기', 'table_chart']);

    actions.specialPaste = ['specialPaste', '선택하여 붙여넣기', 'content_paste_go', '›'];
    lists.context = platformMenus.context.map((id) => actions[id]);
    if (staffHome && !demo) lists.context.unshift(['bookingDetails', '예약 상세 · 메모', 'table_chart']);
    parts.forEach((b) => {
      if (b.dataset.do) buttons[b.dataset.do] = b;
    });
    parts = platformTools.map((id) =>
      id === '|'
        ? sep()
        : id === 'search'
          ? tool('search', '찾기', 'search')
          : parts.find((p) => p.dataset.do === id),
    );
  }
  parts.forEach((b) => {
    if (b.dataset.do) buttons[b.dataset.do] = b;
  });
  $('collapse').append(icon('collapse', '메뉴 숨기기 / 표시', 'keyboard_arrow_up'));
  $('more').append(icon('more', '더보기', 'more_vert'));
  if (!platform)
    $('tab-actions').append(icon('add', '시트 추가', 'add'), icon('allTabs', '모든 시트', 'menu'));
  if (!platform)
    $('tab-scroll').append(
      icon('scrollLeft', '시트 왼쪽으로 스크롤', 'keyboard_arrow_left'),
      icon('scrollRight', '시트 오른쪽으로 스크롤', 'keyboard_arrow_right'),
    );
  if (!platform) $('side-toggle').append(icon('panel', '측면 패널 표시', 'keyboard_arrow_left'));
  function fit() {
    const ribbon = $('ribbon');
    ribbon.replaceChildren(...parts);
    $('more').hidden = false;
    let edge = $('tools').clientWidth - (platform ? 61 : 124);

    const start = ribbon.getBoundingClientRect().left;
    let overflow = false;
    lists.more = [];
    for (const p of parts) {
      if (p.getBoundingClientRect().right - start > edge) overflow = true;
      if (overflow) {
        if (p.dataset.do) lists.more.push([p.dataset.do, p.title]);
        p.remove();
      }
    }
    while (ribbon.lastChild?.classList.contains('sep')) ribbon.lastChild.remove();
    if (platform) {
      const extras = {
        autocomplete: ['autocomplete', '자동완성', 'keyboard'],
        replace: ['replace', '찾기 및 바꾸기', 'find_replace'],
        shortcut: ['shortcut', '단축키 안내', 'keyboard'],
        info: ['info', '편집기 정보', 'help_outline'],
      };
      lists.more.push(null, ...platformMenus.more.map((id) => extras[id]));
    }
    $('more').hidden = !lists.more.length;
  }
  fit();
  new ResizeObserver(fit).observe($('tools'));
}
function panel(mode) {
  const p = $('panel');
  if (p.dataset.mode === mode && !p.hidden) {
    p.hidden = true;
    return;
  }
  p.dataset.mode = mode;
  p.hidden = false;
  const titles = { history: '변경 내역 · 현재 세션', notes: '메모', panel: '시트 및 시간표' };
  p.replaceChildren(el('h3', titles[mode]));
  const close = btn('hidePanel', '닫기');
  p.prepend(close);
  if (mode === 'history') {
    back
      .slice()
      .reverse()
      .forEach((h, i) => p.append(btn('restore:' + i, h.time.toLocaleTimeString('ko-KR') + ' · ' + h.label)));
    if (!back.length) p.append(el('p', '아직 수정한 내용이 없습니다.'));
    else p.append(el('p', '항목을 선택하면 해당 변경 직전으로 복원할 수 있습니다.'));
  }
  if (mode === 'notes') {
    for (const [k, c] of Object.entries(sheet().cells))
      if (c.note) p.append(btn('go:' + k, k + '  ' + c.note));
    if (p.children.length === 2) p.append(el('p', '이 시트에 메모가 없습니다.'));
  }
  if (mode === 'panel')
    for (const [id, t] of [...lists['확장 프로그램'], ...lists.allTabs()]) p.append(btn(id, t));
}
function showPreview() {
  if (book.week) {
    const items = weekPreview(book, read);
    modal(
      '예약 미리보기',
      items.length
        ? book.title +
            ' · 일정 ' +
            items.length +
            '건\n편집 중인 30분 단위 초안입니다. 취소선이 있는 일정은 제외됩니다. 운영 예약에는 반영되지 않습니다.'
        : '선택한 주에 미리 볼 일정이 없습니다.',
    );
    if (!items.length) return;
    const t = el('table');
    for (const [i, fields] of [['날짜', '시간', '공간', '일정'], ...items].entries()) {
      const row = el('tr');
      fields.forEach((v) => row.append(el(i ? 'td' : 'th', v)));
      t.append(row);
    }
    body.append(t);
    return;
  }
  const data = monthlyPlan || preview(sheet(), read);
  const entries = [
    ...data.commonSchedules,
    ...data.weekendRegular,
    ...data.datedReservations,
    ...data.deptManagedSlots,
  ];
  modal(
    '예약 시스템 미리보기',
    entries.length
      ? '현재 시트를 기존 예약 시스템의 1시간 단위로 해석했습니다. 운영 데이터는 변경되지 않습니다.\n정규 ' +
          (data.commonSchedules.length + data.weekendRegular.length) +
          '건 · 날짜 지정 ' +
          data.datedReservations.length +
          '칸 · 부서 관리 ' +
          data.deptManagedSlots.length +
          '건'
      : '해당하는 일정이 없습니다. 월별 시간표의 교실과 시간에 맞춰 입력하세요.',
  );
  if (!entries.length) return;
  const table = el('table'),
    head = el('tr');
  table.append(head);
  for (const h of ['요일 / 날짜', '시간', '공간', '일정', '담당자', '부서']) head.append(el('th', h));
  for (const d of entries) {
    const row = el('tr');
    const day = { mon: '월', tue: '화', wed: '수', thu: '목', fri: '금', sat: '토', sun: '일' }[d.dayId];
    for (const t of [
      d.dateIso || day,
      d.endHour ? d.startHour + ' – ' + d.endHour : d.hour,
      d.room,
      d.teamName,
      d.teacherName,
      d.department,
    ])
      row.append(el('td', t || ''));
    if (d.strikethrough) row.style.textDecoration = 'line-through';
    table.append(row);
  }
  body.append(table);
}
function structure(name) {
  const s = sheet(),
    axis = name === 'row' || name === 'delRow' ? 1 : 0,
    dim = axis ? 'rows' : 'cols',
    size = axis ? 'heights' : 'widths';
  const pos = sel[axis],
    remove = name.startsWith('del'),
    count = remove ? sel[axis + 2] - pos + 1 : 1;
  const delta = remove ? -count : 1;
  if (s[dim] + delta < 1 || (s[dim] + delta) * (axis ? s.cols : s.rows) > MAX_CELLS)
    throw Error('시트 크기 제한을 확인하세요.');
  if (book.sheets.some((p) => Object.values(p.cells).some((c) => c.v?.startsWith('='))))
    throw Error('수식의 참조가 바뀔 수 있어 행·열 구조 변경이 제한됩니다.');
  const mapIndex = (i) => (i < pos ? i : remove && i < pos + count ? null : i + delta);
  for (const [key, span] of Object.entries(s.merges)) {
    const range = bounds(key, span);
    if (
      (range[axis] < pos && range[axis + 2] >= pos) ||
      (remove && range[axis] < pos + count && range[axis + 2] >= pos + count)
    )
      throw Error('걸쳐 있는 셀의 병합을 먼저 해제하세요.');
  }
  change(remove ? '행 또는 열 삭제' : '행 또는 열 삽입', () => {
    for (const field of ['cells', 'merges', size]) {
      const result = {};
      for (const [key, val] of Object.entries(s[field])) {
        if (field === size) {
          const to = mapIndex(+key);
          if (to != null) result[to] = val;
          continue;
        }
        const p = coords(key);
        p[axis] = mapIndex(p[axis]);
        if (p[axis] != null) result[addr(...p)] = val;
      }
      s[field] = result;
    }
    s[dim] += delta;
  });
}
function openWorkbookSearch(allTabs = false) {
  if (finder.visible) finder.close();
  const monthly = allTabs || book.tab != null || !!book.monthId;
  const pages = monthly
    ? (archive?.tabs || []).map((t) => ({ ...t, load: () => (book.tab === t.i ? sheet() : archiveTab(t.i)) }))
    : book.sheets.map((s, i) => ({ i, name: s.name, load: () => s }));
  if (monthly) {
    const months = new Set(book.tab == null && book.monthId ? [book.monthId] : []);
    for (const key of draftKeys()) {
      if (key.startsWith(prefix + 'month-')) months.add(key.slice((prefix + 'month-').length));
    }
    for (const id of [...months].sort()) {
      if (!/^\d{4}-\d{2}$/.test(id) || pages.some((t) => t.month === id)) continue;
      pages.push({
        id,
        name: template(id).name,
        load: () => (book.monthId === id ? sheet() : localMonth(id)),
      });
    }
  }
  return findInWorkbook({
    modal,
    body,
    dialog,
    pages,
    includeHidden: allTabs,
    go,
    openPage(p) {
      if (monthly ? (p.id ? p.id === book.monthId : p.i === book.tab) : p.i === book.index) return;
      if (p.id) return openMonth(new Date(p.id + '-01T00:00:00'));
      if (monthly) return openArchiveTab(p.i);
      switchTab(p.i);
    },
  });
}
const finder = installFind({
  grid,
  focusGrid,
  sheet,
  read: () => read,
  go,
  selection: () => sel,
  replace(hits, options, to) {
    const s = sheet();
    const editable = hits.filter(
      ({ x, y, k }) => !isHeader(book, x, y) && (options.formulas || !s.cells[k].v.startsWith('=')),
    );
    if (!editable.length) {
      notice('고정 머리글이나 수식의 계산 결과는 바꿀 수 없습니다.');
      return false;
    }
    const literal = options.term.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
    const pattern = new RegExp(literal, options.caseSensitive ? 'g' : 'gi');
    change('찾기 및 바꾸기', () => {
      for (const { k } of editable) {
        const c = s.cells[k];
        setCell(s, k, { ...c, v: c.v.replace(pattern, () => to) });
      }
    });
    notice(editable.length + '개 셀을 바꿨습니다.');
    return true;
  },
});
installGestures({
  grid,
  bar: input,
  selection: () => sel,
  sheet,
  dismiss: () => completion.close(),
  commit() {
    if (document.activeElement === input) input.blur();
    else if (ws.edition) ws.closeEditor(ws.edition[0], true);
  },
  preview(drag) {
    return planBookingDrag(book, locations, drag);
  },
  extend(drag, auto) {
    const { from, target, vertical, all } = drag;
    if (isHeader(book, ...from) || isHeader(book, ...target))
      return notice('시간과 공간 이름은 고정되어 있습니다.');
    let plan;
    try {
      plan = auto && planBookingDrag(book, locations, drag);
    } catch (err) {
      return notice(err.message);
    }
    if (plan) {
      change('예약 시간 연장', () => {
        applyBookingDrag(sheet(), plan);
        sel = plan.rect;
      });
      if (workflow && same(sel, plan.rect)) notice(plan.room + ' · ' + plan.label, workflow.review);
      return;
    }
    change('자동 채우기', () => {
      extendRange(sheet(), from, target, vertical, auto);
      sel = all;
    });
  },
});
function rangeInput(v) {
  change('범위 채우기', () => fillInput(sheet(), sel, v, (x, y) => isHeader(book, x, y)));
}
function openCommandMenu() {
  modal('메뉴 검색');
  const field = el('input');
  field.placeholder = '메뉴 검색';
  body.append(field);
  const group = el('div');
  body.append(group);
  field.oninput = () => {
    group.replaceChildren();
    for (const [id, title] of menus.flatMap((n) => lists[n]).filter(Boolean)) {
      if (title.includes(field.value)) group.append(btn(id, title, null, 'line'));
    }
  };
  field.oninput();
  field.focus();
}
function sortRows(desc) {
  const [x, y, r, b] = sel;
  if (b === y || mergeKeys(sheet(), sel).length) throw Error('병합되지 않은 두 행 이상의 범위를 선택하세요.');
  const s = sheet(),
    old = structuredClone(s.cells);
  const rows = Array.from({ length: b - y + 1 }, (_, i) => y + i).sort(
    (a, b) =>
      (old[addr(x, a)]?.v || '').localeCompare(old[addr(x, b)]?.v || '', 'ko', { numeric: true }) *
      (desc ? -1 : 1),
  );
  change('정렬', () => each(sel, (k, i, j) => setCell(s, k, old[addr(i, rows[j - y])] || {})));
}
async function downloadArchive() {
  if (!archive) return;
  persist();
  if (!saved) throw Error('기기 저장 공간이 부족합니다. 현재 시트를 따로 내려받으세요.');
  const changes = [];
  for (const tab of archive.tabs) {
    const diff = stored(prefix + 'tab-' + tab.i, true);
    if (diff && Object.keys(diff).length) changes.push({ tab, diff });
  }
  for (const key of draftKeys().sort()) {
    if (!key.startsWith(prefix + 'month-')) continue;
    const id = key.slice((prefix + 'month-').length);
    if (!/^\d{4}-\d{2}$/.test(id) || !Object.keys(stored(key, true) || {}).length) continue;
    const s = localMonth(id);
    if (archive.tabs.some((t) => t.name === s.name)) continue;
    const tab = {
      i: archive.tabs.length + changes.length,
      name: s.name,
      path: 'xl/worksheets/month' + id + '.xml',
      new: true,
    };
    changes.push({ tab, diff: delta(blank(s.name), s) });
  }
  notice('전체 시트를 준비하고 있습니다.');
  const buffer = await saveArchive(archive, changes, ExcelJS, FormulaParser);
  downloadBytes(buffer, '유스나루-월별-시간표-수정본.xlsx');
  notice('월별 통합 문서를 내려받았습니다. 주간 예외는 해당 주에서 따로 내려받으세요.');
}
async function download() {
  const buffer = await exportFile(book, ExcelJS, read);
  downloadBytes(buffer, book.title + '.xlsx');
}
function downloadBytes(buffer, name) {
  const a = el('a');
  a.download = name;
  a.href = URL.createObjectURL(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

function visitWeek(id, day = 0) {
  if (week !== id || !book.week) {
    if (!saved && !confirm('현재 초안이 저장되지 않았습니다. 다른 주차로 이동하시겠습니까?')) return;
    const next = initialWeek(id);
    week = id;
    book = next;
    brush = null;
    back.length = 0;
    forward.length = 0;
  }
  book.index = day;
  sel = [1, 1, 1, 1];
  persist();
  render(true);
  document.body.classList.remove('show-dates');
}
function visitMonth(date) {
  month = new Date(date.getFullYear(), date.getMonth(), 1);
  if (book.monthId || book.tab != null) {
    openMonth(month);
    if (innerWidth <= 930) document.body.classList.add('show-dates');
    return;
  }
  const weeks = monthWeeks(month);
  const row =
    weeks.find((w) => w.id === getWeekId(new Date())) ||
    weeks.find((w) => weekDays(w.id)[3].getMonth() === month.getMonth()) ||
    weeks[0];
  visitWeek(row.id);
  if (innerWidth <= 930) document.body.classList.add('show-dates');
}
function run(id, anchor, tabMenu = false) {
  const split = id.indexOf(':');
  const action = split < 0 ? id : id.slice(0, split),
    value = split < 0 ? undefined : id.slice(split + 1);
  const s = sheet(),
    c = cell(),
    [x, y, r, b] = sel;
  if (live?.active && ['new', 'open', 'fromAdmin', 'example', 'template'].includes(action))
    return notice('개인 초안으로 돌아간 뒤 파일을 열 수 있습니다.');
  if (Object.hasOwn(lists, id)) return showList(id, anchor);
  if (['bold', 'italic', 'strike', 'underline', 'wrap', 'rotate'].includes(id)) return toggle(id);
  if (['align', 'vertical', 'border', 'font', 'size', 'num'].includes(action))
    return style(action === 'num' ? 'number' : action, action === 'size' ? +value : value);
  if (action === 'fill' || action === 'color')
    return value === undefined ? swatches(action, anchor) : style(action, value);
  if (['delRow', 'delCol', 'row', 'column'].includes(id)) return structure(id);
  switch (action) {
    case 'statistics': {
      const stats = rangeStats(s, sel, read);
      lists.metrics = Object.entries(stats).map(([k, n]) => [
        'metric:' + k,
        k + '   ' + n.toLocaleString('ko-KR', { maximumFractionDigits: 8 }),
        k === statsMode ? 'check' : null,
      ]);
      return showList('metrics', anchor);
    }
    case 'metric':
      statsMode = value;
      return syncSelection();
    case 'stampDate':
    case 'stampTime':
      return rangeInput(stamp(action === 'stampTime'));
    case 'fillDown':
    case 'fillRight':
      if (isHeader(book, x, y)) return notice('시간표 본문을 선택하세요.');
      return change('범위 채우기', () => fillEdge(s, sel, action === 'fillDown'));
    case 'selectAll':
      return select([0, 0, s.cols - 1, s.rows - 1]);
    case 'selectRow':
      return select([0, y, s.cols - 1, b]);
    case 'selectCol':
      return select([x, 0, r, s.rows - 1]);
    case 'contextHere':
      return showList('context', ws.records[y][x].element);
    case 'next':
    case 'previous':
      return finder.visible ? finder.move(action === 'next' ? 1 : -1) : finder.open();
    case 'validation':
      return ask(
        '드롭다운 설정',
        [['선택 항목', c.options?.join('\n') || '', true]],
        (text) => {
          const values = [
            ...new Set(
              text
                .split(/\r?\n|,/)
                .map((v) => v.trim())
                .filter(Boolean),
            ),
          ];
          if (
            !values.length ||
            values.join(',').length > 250 ||
            values.some((v) => /^[=+\-@]/.test(v) || v.includes('"'))
          )
            throw Error('항목을 확인하세요. 전체 길이는 최대 250자입니다.');
          style('options', values);
        },
        '적용',
        '항목을 한 줄에 하나씩 입력하세요. 목록에 없는 값도 직접 입력할 수 있습니다.',
      );
    case 'removeValidation':
      return style('options', null);
    case 'pickOption':
      return apply('드롭다운 선택', (old) => ({ ...old, v: c.options[+value] }));
    case 'splitText': {
      if (x !== r || isHeader(book, x, y)) throw Error('시간표 본문에서 한 열을 선택하세요.');
      return ask(
        '텍스트를 열로 분할',
        [['구분 기호', ',']],
        (delimiter) => {
          if (!delimiter) throw Error('구분 기호를 입력하세요.');
          change('텍스트 분할', () => {
            for (let j = y; j <= b; j++) {
              const current = s.cells[addr(x, j)]?.v;
              if (!current || current.startsWith('=')) continue;
              const pieces = current.split(delimiter);
              if (x + pieces.length > s.cols || mergeKeys(s, [x, j, x + pieces.length - 1, j]).length)
                throw Error('병합되지 않은 빈 열이 필요합니다.');
              pieces.forEach((v, i) => {
                const key = addr(x + i, j);
                if (i && s.cells[key]?.v) throw Error('오른쪽에 있는 기존 내용을 먼저 옮겨 주세요.');
                setCell(s, key, { ...s.cells[key], v: v.trim() });
              });
            }
          });
        },
        '분할',
      );
    }
    case 'autocomplete':
      return notice(completion.toggle() ? '자동완성을 켰습니다.' : '자동완성을 껐습니다.');
    case 'workbookSearch':
      return openWorkbookSearch();
    case 'cellComment':
      return discussion?.open();
    case 'comments':
      return discussion?.open(true);
    case 'bookingDetails': {
      if (staffHome && !demo)
        parent.postMessage(
          {
            type: 'staff-sheet:details',
            ...selectedBooking(book, locations, sel),
          },
          location.origin,
        );
      return;
    }
    case 'commentRequest':
      return workflow?.comment();
    case 'monthInput':
      return openMonth(month);
    case 'rawTab':
      return openArchiveTab(+value);
    case 'archiveIndex':
      return archiveIndex();
    case 'cellContents':
      return cellContents();
    case 'archiveSearch':
      return openWorkbookSearch(true);
    case 'inspectArchive':
    case 'publishArchive':
      return reviewArchive(action === 'publishArchive');
    case 'saveArchive':
      return downloadArchive().catch((e) => notice('내려받기 실패 · ' + e.message));
    case 'rawDownload':
      return downloadBytes(archive.bytes, '유스나루-원본-전체.xlsx');
    case 'backToAdmin':
      return parent.postMessage({ type: 'schedule-editor:close' }, location.origin);
    case 'fromAdmin':
      return parent.postMessage({ type: 'schedule-editor:read', week }, location.origin);
    case 'dates':
      return document.body.classList.toggle('show-dates');
    case 'hideDates':
      return document.body.classList.remove('show-dates');
    case 'today':
      month = new Date();
      return visitWeek(getWeekId(month), (month.getDay() + 6) % 7);
    case 'monthBack':
    case 'monthNext':
      return visitMonth(new Date(month.getFullYear(), month.getMonth() + (id === 'monthBack' ? -1 : 1), 1));
    case 'date':
      month = new Date(+value);
      return visitWeek(getWeekId(month), (month.getDay() + 6) % 7);
    case 'week':
      return visitWeek(value);
    case 'new':
      return ask(
        '새 스프레드시트',
        [],
        () =>
          change('새 문서', () => {
            book = create();
            sel = [0, 0, 0, 0];
          }),
        '새로 만들기',
        '이 기기의 문서가 빈 문서로 바뀝니다. 보관하려면 먼저 다운로드하세요.',
      );
    case 'open':
      return $('open').click();
    case 'download':
      return download().catch((e) => notice(e.message));
    case 'save':
      persist();
      if (live?.active) return notice($('save-status').textContent);
      return notice(
        saved
          ? '현재 브라우저에 저장했습니다. 구글 드라이브에는 전송되지 않습니다.'
          : '파일로 다운로드하세요.',
      );
    case 'print':
      return window.print();
    case 'rename':
      $('title').focus();
      return $('title').select();
    case 'star':
      return change('별표 표시', () => (book.star = !book.star));
    case 'meet':
      return window.open('https://meet.google.com/', '_blank', 'noopener,noreferrer');
    case 'share':
      modal('공유', '이 문서는 이 기기에만 저장됩니다. 사본을 다운로드해 공유할 수 있습니다.');
      body.append(el('br'), btn('download', 'Excel 파일 다운로드'));
      return;
    case 'info':
      return modal(
        'Open Schedule v2',
        '개인 초안은 브라우저에 저장됩니다. 직원 공동 편집을 시작하면 선택 위치와 셀 변경이 다른 직원에게 표시됩니다. 직원 계정에서 신청한 항목만 담당자의 승인을 거쳐 예약됩니다. 체험 모드는 운영 예약에 연결되지 않습니다.\n\n파일 메뉴에서 .xlsx 사본을 내려받을 수 있습니다. 지원하지 않는 서식과 수식이 있을 수 있으니 원본은 따로 보관하세요.\n\nJspreadsheet CE · jSuites · fast-formula-parser · ExcelJS · fflate · Material Icons · Roboto',
      );
    case 'shortcut':
      return modal(
        '단축키 안내',
        '활동 셀의 오른쪽 아래 점을 아래로 끌어 예약 시간을 늘리고, 예약 신청을 눌러 확인하세요.\n' +
          '더블클릭 또는 F2　셀 수정\n자동완성　Tab 첫 후보 입력 · ↑↓ 선택 후 Enter · Esc 닫기\nEnter / Tab　아래 / 오른쪽 이동\nShift + 방향키　범위 선택\n' +
          meta +
          'C / X / V　복사 / 잘라내기 / 붙여넣기\n' +
          meta +
          'Z / Y　실행취소 / 재실행\n' +
          meta +
          'B / I / U　굵게 / 기울임꼴 / 밑줄\n' +
          meta +
          'F / G　찾기 / 다음 결과\n' +
          meta +
          'S　저장 상태 확인\n' +
          meta +
          'D / R　아래로 / 오른쪽으로 채우기\n' +
          meta +
          'Enter　선택 범위 채우기\nAlt + Enter　셀 안에서 줄바꿈\nF4　수식의 절대·상대 참조 전환\nShift + F2　메모 삽입 / 수정\n' +
          meta +
          'Alt + M　댓글 추가\n' +
          meta +
          '; / Shift + ;　날짜 / 시간 입력\n' +
          meta +
          'Shift + H　찾기 및 바꾸기\n\n수식 예시　=SUM(A1:A5)',
      );
    case 'commands':
      return openCommandMenu();
    case 'undo':
      return history();
    case 'redo':
      return history(true);
    case 'clear':
      return apply('값 삭제', (c) => ({ ...c, v: '' }));
    case 'reset':
      return apply('모두 지우기', () => ({}));
    case 'formatClear':
      return apply('서식 지우기', (c) => ({ v: c.v, note: c.note }));
    case 'trim':
      return apply('공백 삭제', (c) => ({ ...c, v: c.v?.trim() }));
    case 'ascending':
    case 'descending':
      return sortRows(action === 'descending');
    case 'filter':
      if (filter) {
        for (const row of ws.rows) row.element.style.display = '';
        filter = false;
        return;
      }
      return ask(
        '열 필터 · ' + letter(x),
        [['포함할 텍스트', '']],
        (term) => {
          if (!term) return;
          ws.rows.forEach(
            (row, j) =>
              (row.element.style.display = String(read(s, x, j) ?? '').includes(term) ? '' : 'none'),
          );
          filter = true;
          notice('필터를 다시 누르면 모든 행이 표시됩니다.');
        },
        '적용',
      );
    case 'copy':
    case 'cut':
      return copy(action === 'cut');
    case 'paste':
    case 'pasteValues':
    case 'pasteFormats':
    case 'pasteFormulas':
    case 'transpose': {
      const mode = {
        paste: 'all',
        pasteValues: 'values',
        pasteFormats: 'formats',
        pasteFormulas: 'formulas',
        transpose: 'transpose',
      }[action];
      if (clip && mode !== 'all' && mode !== 'values') return insertText(clip.values, mode);
      if (clip && !navigator.clipboard?.readText) return insertText(clip.values, mode);
      if (!navigator.clipboard?.readText) return notice('붙여넣기 단축키를 사용하세요. ' + meta + 'V');
      return navigator.clipboard
        .readText()
        .then((txt) => insertText(txt, mode))
        .catch(() =>
          clip ? insertText(clip.values, mode) : notice('붙여넣기 단축키를 사용하세요. ' + meta + 'V'),
        );
    }
    case 'join':
    case 'merge':
    case 'unmerge':
      if (isHeader(book, x, y)) throw Error('시간과 공간 이름은 병합할 수 없습니다.');
      return change('셀 병합 변경', () => {
        const hits = mergeKeys(s, sel);
        if (action === 'unmerge' || (action === 'join' && hits.length)) hits.forEach((k) => unmerge(s, k));
        else merge(s, sel);
      });
    case 'brush': {
      const { v, note, ...formatting } = c;
      brush = brush ? null : formatting;
      syncSelection();
      if (brush) notice('서식을 적용할 셀을 선택하세요.');
      return;
    }
    case 'larger':
    case 'smaller':
      return style(
        'size',
        Math.max(6, Math.min(96, (c.size || (book.week ? 10 : 11)) + (id === 'larger' ? 1 : -1))),
      );
    case 'less':
    case 'plus':
      return style(
        'decimals',
        Math.max(
          0,
          Math.min(10, (c.decimals ?? (c.v?.split('.')[1]?.length || 0)) + (id === 'plus' ? 1 : -1)),
        ),
      );
    case 'won':
    case 'percent':
      return style('number', c.number === id ? '' : id);
    case 'go':
      return go(value);
    case 'goto':
      return ask('범위로 이동', [['셀 주소', address.value]], go, '이동');
    case 'replace':
    case 'search':
      return finder.open(id === 'replace');
    case 'grid':
      return grid.classList.toggle('no-lines');
    case 'formulaBar':
      $('formula').hidden = !$('formula').hidden;
      return;
    case 'collapse':
      $('header').hidden = !$('header').hidden;
      $('collapse').firstChild.innerHTML = svg(
        $('header').hidden ? 'keyboard_arrow_down' : 'keyboard_arrow_up',
      );
      return;
    case 'full':
      return (
        document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
      ).catch(() => notice('전체 화면을 사용할 수 없습니다.'));
    case 'zoom':
      zoom = +value;
      buttons.zooms.firstChild.nodeValue = value + '%';
      return render();
    case 'note':
      return ask(
        '메모 · ' + first(),
        [['메모', c.note || '', true]],
        (text) => {
          if (!isHeader(book, ...sel)) change('메모 수정', () => setCell(s, first(), { ...c, note: text }));
        },
        '저장',
        '내용을 비워 저장하면 메모가 삭제됩니다.',
      );
    case 'link':
      return ask(
        '링크 삽입',
        [
          ['표시할 텍스트', c.v || ''],
          ['웹 주소', c.link || 'https://'],
        ],
        (v, link) => {
          if (!/^https?:\/\/\S+$/i.test(link)) throw Error('웹 주소를 확인하세요.');
          apply('링크 삽입', (c) => ({ ...c, v: v || link, link, color: '#1155cc', underline: true }));
        },
        '적용',
        '링크가 있는 셀에서 ' + meta + 'Enter를 누르면 열립니다.',
      );
    case 'sum':
    case 'func': {
      if (isHeader(book, x, y)) throw Error('일정 영역을 선택하세요.');
      const multiple = x !== r || y !== b;
      const target = multiple ? addr(x, b + 1) : first();
      if ((b + 1 >= s.rows && multiple) || s.cells[target]?.v)
        throw Error('결과를 표시할 빈 셀이 필요합니다.');
      if (!multiple) {
        input.focus();
        input.value = '=' + (value || 'SUM') + '()';
        input.setSelectionRange(input.value.length - 1, input.value.length - 1);
        return;
      }
      return change('함수 삽입', () =>
        setCell(s, target, { ...s.cells[target], v: '=' + (value || 'SUM') + '(' + address.value + ')' }),
      );
    }
    case 'tab':
      if (book.index !== +value) switchTab(+value);
      if (!platform && tabMenu) showList('tabMenu', $('tabs').children[+value]);
      return;
    case 'add': {
      let i = 1;
      while (book.sheets.some((p) => p.name === '시트' + i)) i++;
      return addSheet(blank('시트' + i));
    }
    case 'renameSheet':
      return ask('시트 이름 바꾸기', [['이름', s.name]], (name) => {
        if (
          !name.trim() ||
          name.length > 31 ||
          /[\\/?*:[\]]/.test(name) ||
          book.sheets.some((p) => p !== s && p.name.toLowerCase() === name.toLowerCase())
        )
          throw Error('다른 시트 이름을 입력하세요.');
        change('시트 이름 변경', () => (s.name = name));
      });
    case 'dup':
      return addSheet(structuredClone(s));
    case 'deleteSheet':
      if (book.sheets.length === 1) throw Error('마지막 시트는 삭제할 수 없습니다.');
      return ask(
        '시트를 삭제하시겠습니까?',
        [],
        () =>
          change('시트 삭제', () => {
            book.sheets.splice(book.index, 1);
            book.index = Math.max(0, book.index - 1);
          }),
        '삭제',
        s.name,
      );
    case 'leftTab':
    case 'rightTab': {
      const to = book.index + (id === 'leftTab' ? -1 : 1);
      if (!book.sheets[to]) return notice('더 이상 이동할 수 없습니다.');
      return change('시트 이동', () => {
        book.sheets.splice(book.index, 1);
        book.sheets.splice(to, 0, s);
        book.index = to;
      });
    }
    case 'scrollLeft':
    case 'scrollRight':
      return $('tabs').scrollBy({ left: id === 'scrollLeft' ? -280 : 280, behavior: 'smooth' });
    case 'example':
      return addSheet(timetable(monthName(), true));
    case 'template':
      return ask(
        '월별 시간표 추가',
        [['연월', monthName()]],
        (name) => {
          if (!/^\d{4}년 (?:[1-9]|1[012])월$/.test(name))
            throw Error('예시와 같은 형식으로 입력하세요. ' + monthName());
          addSheet(timetable(name));
        },
        '추가',
        '23개 공간과 월요일부터 일요일까지 30분 간격의 시간표를 만듭니다.',
      );
    case 'preview':
      return showPreview();
    case 'notes':
    case 'history':
    case 'panel':
      return panel(id);
    case 'hidePanel':
      $('panel').hidden = true;
      return;
    case 'restore':
      return ask(
        '이전 상태로 복원',
        [],
        () => {
          const snapshot = back.at(-1 - value);
          if (!snapshot) return;
          change('변경 복원', () => (book = JSON.parse(snapshot.before)));
          $('panel').hidden = true;
        },
        '복원',
        '선택한 작업 직전의 문서로 되돌립니다.',
      );
    case 'dismiss':
      return dialog.close();
  }
}
function execute(...args) {
  try {
    run(...args);
  } catch (err) {
    notice(err.message);
  }
}
function commitInput() {
  const s = sheet(),
    k = first(),
    v = input.value;
  if (isHeader(book, ...sel) || v === (s.cells[k]?.v || '')) return;
  change('셀 입력', () => setCell(s, k, { ...s.cells[k], v }));
}
$('title').oninput = resizeTitle;
$('title').onchange = () =>
  change('문서 이름 변경', () => (book.title = $('title').value.trim() || '제목 없는 스프레드시트'), false);
input.onblur = commitInput;
address.onblur = syncSelection;
$('open').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file || live?.active) return;
  try {
    if (platform && file.size <= 10485760) {
      const data = archiveReader(new Uint8Array(await file.arrayBuffer()));
      if (data.tabs.length > 36 || data.tabs.some((t) => t.month || t.hidden)) {
        ask(
          '월별 파일 열기',
          [],
          () => {
            mountArchive(data);
            back.length = 0;
            forward.length = 0;
            persist();
            render(true);
          },
          '열기',
          file.name +
            ' · 시트 ' +
            data.tabs.length +
            '개\n' +
            tabCounts(data.tabs) +
            '\n개인 초안으로 엽니다. ' +
            (canPublish()
              ? '직원과 공유하려면 파일 메뉴에서 직원 공용 원본 등록을 선택하세요.'
              : '같은 파일을 연 직원과 함께 작업하려면 공동 편집을 시작하세요.'),
        );
        return;
      }
    }
    const loaded = await loadFile(file, ExcelJS, platform);
    ask(
      'Excel 파일 열기',
      [],
      () => {
        if (platform && loaded.week) {
          month = weekDays(loaded.week)[3];
          visitWeek(loaded.week);
          if (week !== loaded.week) return;
        }
        change('파일 열기', () => {
          book = loaded;
          sel = [0, 0, 0, 0];
        });
      },
      '열기',
      file.name +
        ' · 시트 ' +
        loaded.sheets.length +
        '개\n해당 로컬 초안을 교체합니다. 일부 서식과 수식은 달라질 수 있습니다. 원본은 그대로 유지됩니다.',
    );
  } catch (error) {
    notice('파일을 열 수 없습니다. ' + error.message);
  }
};
dialog.onclose = () => {
  if (!dialog.open) focusGrid();
};
document.addEventListener(
  'mousedown',
  (e) => {
    if (finder.contains(e)) {
      e.stopPropagation();
      if (ws?.edition) ws.closeEditor(ws.edition[0], true);
      return;
    }
    if ($('staffDialog')?.open) {
      e.stopPropagation();
      return;
    }
    if (!popup.contains(e.target) && !e.target.closest('button.open')) menuClose();
    if (!grid.contains(e.target)) {
      e.stopPropagation();
      if (ws?.edition) ws.closeEditor(ws.edition[0], true);
      if (e.target.closest('button') && !dialog.open) e.preventDefault();
    }
  },
  true,
);
document.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-do]');
  if (!b || b.disabled) return;
  const opened = b.classList.contains('open');
  const fromPopup = popup.contains(b);
  const anchor = fromPopup ? b.getBoundingClientRect().toJSON() : b;
  if (fromPopup) anchor.bottom = anchor.top;
  menuClose();
  if (opened) return;
  if (dialog.open) dialog.close();
  if (document.activeElement === input) input.blur();
  if (!b.closest('#panel') && !['panel', 'history', 'notes'].includes(b.dataset.do)) $('panel').hidden = true;
  if (b.dataset.do !== 'rename') focusGrid();
  execute(b.dataset.do, anchor, e.target.tagName === 'I');
});
grid.addEventListener(
  'contextmenu',
  (e) => {
    const td = e.target.closest('td[data-x][data-y]');
    if (!td || ws.edition) return;
    e.preventDefault();
    e.stopPropagation();
    const x = +td.dataset.x,
      y = +td.dataset.y;
    if (x < sel[0] || x > sel[2] || y < sel[1] || y > sel[3]) select([x, y, x, y]);
    showList('context', { left: e.clientX, top: e.clientY, bottom: e.clientY });
  },
  true,
);
grid.addEventListener('click', (e) => {
  const td = e.target.closest('td[data-options]');
  if (!td || ws.edition || td.getBoundingClientRect().right - e.clientX > 22) return;
  const options = cell().options;
  if (!options) return;
  lists.optionItems = options.map((text, i) => ['pickOption:' + i, text, text === cell().v ? 'check' : null]);
  showList('optionItems', td);
});
grid.addEventListener('mouseup', () => {
  if (!brush) return;
  const format = brush;
  brush = null;
  setTimeout(() => apply('서식 붙여넣기', (c) => ({ ...format, v: c.v, note: c.note })), 0);
});
const outside = (e) =>
  dialog.open ||
  $('staffDialog')?.open ||
  e.target.matches('textarea:not(.jss_textarea),input,select') ||
  ws?.edition;
for (const type of ['copy', 'cut', 'paste'])
  document.addEventListener(
    type,
    (e) => {
      if (outside(e)) {
        e.stopPropagation();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      if (type === 'paste') {
        insertText(
          e.clipboardData.getData('text/plain'),
          pasteOnly ? 'values' : 'all',
          e.clipboardData.getData('text/html'),
        );
        pasteOnly = false;
      } else copy(type === 'cut', e);
    },
    true,
  );
document.addEventListener(
  'keydown',
  (e) => {
    if ($('staffDialog')?.open) {
      e.stopPropagation();
      return;
    }
    if (finder.contains(e)) {
      e.stopPropagation();
      finder.key(e);
      return;
    }
    if (!ws || completion.keydown(e)) return;
    const k = e.key.toLowerCase(),
      cmd = e.ctrlKey || e.metaKey;
    if (e.isComposing || (e.keyCode === 229 && ws.edition)) {
      e.stopPropagation();
      return;
    }
    if (dialog.open) {
      e.stopPropagation();
      return;
    }
    if ((ws.edition || e.target === input) && k === 'enter' && (e.altKey || cmd)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      const field = ws.edition ? ws.edition[0].querySelector('textarea') : input;
      if (!field || field.readOnly) return;
      const multiple = sel[0] !== sel[2] || sel[1] !== sel[3];
      completion.close();
      if (cmd && multiple && !e.altKey) {
        const text = field.value;
        if (ws.edition) ws.closeEditor(ws.edition[0], false);
        else {
          input.value = cell().v || '';
          input.blur();
        }
        rangeInput(text);
        focusGrid();
      } else {
        field.setRangeText('\n', field.selectionStart, field.selectionEnd, 'end');
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return;
    }
    if ([input, address, $('title')].includes(e.target)) {
      e.stopPropagation();
      if (k === 'escape') {
        e.preventDefault();
        input.value = cell().v || '';
        $('title').value = book.title;
        focusGrid();
      } else if (k === 'enter' && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        const v = e.target.value;
        focusGrid();
        if (e.target === address) execute('go:' + v);
      }
      return;
    }
    if (ws.edition) {
      if (cmd && ['c', 'v', 'x', 'a', 'z'].includes(k)) e.stopPropagation();
      return;
    }
    if (k === 'escape' && document.body.classList.contains('show-dates')) {
      execute('hideDates');
      e.stopPropagation();
      return;
    }
    if (!popup.hidden && k === 'escape') {
      menuClose();
      focusGrid();
      e.stopPropagation();
      return;
    }
    if (e.target.closest('button') && ['enter', ' '].includes(k)) {
      e.stopPropagation();
      return;
    }
    if (k === 'escape' && finder.visible) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return finder.close();
    }
    if (cmd && !e.shiftKey && !e.altKey && k === 'enter' && !cell().link) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return rangeInput(cell().v || '');
    }
    const shortcut = shortcutFor(e);

    if (!shortcut && cmd && ['c', 'v', 'x'].includes(k)) {
      pasteOnly = k === 'v' && e.shiftKey;
      e.stopImmediatePropagation();
      return;
    }
    if ((cmd || e.altKey) && k === 'enter' && cell().link) {
      e.preventDefault();
      e.stopImmediatePropagation();
      window.open(cell().link, '_blank', 'noopener,noreferrer');
      return;
    }
    const action = shortcut || (['delete', 'backspace'].includes(k) ? 'clear' : null);
    if (action) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (action === 'cellComment' && !platform) return execute('note');
      execute(action, ws.records[sel[1]][sel[0]].element);
    }
  },
  true,
);
window.addEventListener('pagehide', () => {
  if (document.activeElement === input) input.blur();
  if (ws?.edition) ws.closeEditor(ws.edition[0], true);
});
if (platform) {
  $('month-picker').onchange = (e) => {
    const [year, m] = e.target.value.split('-').map(Number);
    if (year >= 1900 && year <= 9999 && m) visitMonth(new Date(year, m - 1, 1));
  };
  if (embedded && !staffHome)
    window.addEventListener('message', (event) => {
      const data = event.data;
      if (
        event.origin !== location.origin ||
        event.source !== parent ||
        data?.type !== 'schedule-editor:rows' ||
        data.week !== week
      )
        return;
      if (live?.active) return;
      if (data.error) return notice(data.error);
      if (!data.rows?.length) return notice('선택한 주에 불러올 예약이 없습니다.');
      const id = week;
      ask(
        '기존 예약 불러오기',
        [],
        () => {
          if (week !== id) return;
          change('예약 사본 불러오기', () => {
            book = fillFromReservations(id, data.rows);
            sel = [1, 1, 1, 1];
          });
        },
        '불러오기',
        '등록된 예약 ' +
          data.rows.length +
          '칸으로 이 주의 로컬 초안을 교체합니다. 고정 일정과 외부 휴일은 포함되지 않습니다. 운영 데이터는 그대로 유지됩니다.',
      );
    });
}

// The collaborative store contains only the overrides made in the shared
// document. Navigating, exporting and building weekly views read that same store.
function livePageName(id) {
  if (id.startsWith('tab-')) return archive?.tabs[+id.slice(4)]?.name || '시트';
  if (id.startsWith('month-')) return id.slice(6);
  return formatIsoDate(weekDays(id.slice(5, -2))[+id.at(-1)]);
}
function followPeer({ page, range }) {
  if (page !== pageId(book)) {
    if (page.startsWith('tab-')) {
      const i = +page.slice(4);
      if (!archive?.tabs[i]) return notice('같은 원본 파일을 열어 주세요.');
      openArchiveTab(i);
    } else if (page.startsWith('month-')) openMonth(new Date(page.slice(6) + '-01T00:00:00'));
    else visitWeek(page.slice(5, -2), +page.at(-1));
  }
  try {
    go(range);
  } catch {
    notice('선택한 범위를 표시할 수 없습니다.');
  }
}
function liveCursor() {
  const a = first(),
    b = addr(sel[2], sel[3]);
  return {
    page: pageId(book),
    range: a === b ? a : a + ':' + b,
    editing: !!ws?.edition || (document.activeElement === input && !input.readOnly),
  };
}
// Carry unrelated peer changes into every undo/redo snapshot. Stop at the
// first overlapping edit so that undo cannot restore a colleague's old value.
function updateHistory(stack, prior, next) {
  const changes = next.sheets.map((s, i) => delta(prior.sheets[i], s));
  for (let n = stack.length - 1; n >= 0; n--) {
    const snapshot = JSON.parse(stack[n].before);
    for (const [i, theirs] of changes.entries()) {
      if (!Object.keys(theirs).length) continue;
      const mine = delta(prior.sheets[i], snapshot.sheets[i]);
      const { conflicts } = rebasePage({}, mine, theirs);
      if (conflicts.length) {
        stack.splice(0, n + 1);
        return;
      }
      snapshot.sheets[i] = withDelta(snapshot.sheets[i], theirs);
    }
    stack[n].before = JSON.stringify(snapshot);
  }
}
// Apply unrelated edits even during composition. A change to the editor's target
// or to its geometry waits until the user has committed or cancelled the input.
function canPatchLive(pages, base) {
  if (!(ws?.edition || document.activeElement === input) || dialog.open || $('staffDialog').open)
    return false;
  const id = pageId(book);
  for (const [key, page] of Object.entries(pages)) {
    if (key !== id) return false;
    const prior = base[id] || {};
    for (const field of ['merges', 'heights', 'widths']) if (!same(page[field], prior[field])) return false;
    let overlaps = false;
    each(sel, (k) => {
      if (!same(page.cells?.[k], prior.cells?.[k])) overlaps = true;
    });
    if (overlaps) return false;
  }
  return true;
}
function patchLiveGrid(prior) {
  const old = prior.sheets[book.index],
    next = sheet();
  if (!['merges', 'heights', 'widths'].every((key) => same(old[key], next[key]))) return false;
  for (const [key, c] of Object.entries(delta(old, next).cells || {})) {
    const [x, y] = coords(key);
    const td = ws.records[y][x].element;
    ws.options.data[y][x] = c?.v || '';
    if (+td.dataset.x !== x || +td.dataset.y !== y) continue;
    td.textContent = '';
    for (const prop of [
      'backgroundColor',
      'color',
      'fontWeight',
      'fontStyle',
      'writingMode',
      'fontFamily',
      'fontSize',
      'textDecoration',
      'textAlign',
      'verticalAlign',
      'whiteSpace',
      'overflowWrap',
    ])
      td.style[prop] = '';
    td.style.removeProperty('--br');
    delete td.dataset.options;
    delete td.dataset.note;
    td.removeAttribute('title');
  }
  // The grid's editing callbacks close over this original sheet object.
  Object.assign(old, next);
  book.sheets[book.index] = old;
  paint();
  if (!ws.edition) syncSelection();
  return true;
}
function loadShared(reset, changed = []) {
  const prior = book;
  if (book.week) {
    if (!reset && changed.every((id) => id.startsWith('week-') && !id.startsWith('week-' + book.week + '-')))
      return;
    const i = book.index;
    book = initialWeek(book.week);
    book.index = i;
  } else if (book.tab != null) openArchiveTab(book.tab, false);
  else openMonth(month, false);
  if (reset) {
    back.length = forward.length = 0;
    clip = brush = null;
    $('panel').hidden = true;
    saved = true;
  } else {
    if (same(book.sheets, prior.sheets)) {
      // Grid callbacks keep a reference to the active sheet.
      book = prior;
      paint();
      if (!ws.edition) syncSelection();
      return;
    }
    updateHistory(back, prior, book);
    updateHistory(forward, prior, book);
    if (!$('panel').hidden) $('panel').hidden = true;
    if (patchLiveGrid(prior)) return;
  }
  render();
}
let workflow, discussion;
initTools();
if (platform) {
  const staffSession = demo ? practiceSession(prefix + 'practice') : session;
  discussion = createDiscussion({
    session: staffSession,
    grid,
    dialog,
    body,
    modal,
    go,
    first,
    notice,
    context() {
      const key = book.week
        ? 'week:' + book.week + ':' + book.index
        : archive && book.tab != null
          ? 'archive:' + archive.signature + ':' + book.tab
          : book.monthId
            ? 'month:' + book.monthId
            : null;
      return {
        key,
        cell(k) {
          const [x, y] = coords(k);
          return ws?.records[y]?.[x]?.element;
        },
      };
    },
  });
  workflow = setupStaff(
    staffSession,
    (comment) => bookingBlock(book, sel, locations, read, comment),
    markRequests,
  );
  live = collaboration({
    session: staffSession,
    grid,
    dialog,
    modal,
    body,
    notice,
    location: liveCursor,
    archive: () => archive,
    pageName: livePageName,
    follow: followPeer,
    reload: loadShared,
    bundled: !!bundled,
    identity: () => workflow.identity(),
    canPatch: canPatchLive,
    occupied: () =>
      !!ws?.edition ||
      dialog.open ||
      $('staffDialog').open ||
      !popup.hidden ||
      document.activeElement?.matches('textarea,input,select'),
    cellAt: (x, y) => ws?.records[y]?.[x]?.element,
  });
  $('staffDialog').onclose = () => {
    document.body.classList.remove('show-dates');
    focusGrid();
  };
}
persist();
render(true);
if (platform && !demo && !embedded && book.week) {
  const params = new URLSearchParams(location.search);
  const x = ALL_ROOMS.indexOf(params.get('room')) + 1,
    y = Math.max(1, 1 + 2 * HOURS.indexOf(params.get('hour')));
  if (x && params.get('week') === book.week) {
    select([x, y, x, y], true);
    window.history.replaceState(null, '', location.pathname);
  }
}

if (platform && demo && location.hash.startsWith('#shared=')) {
  const page = location.hash.slice(8);
  if (/^(week-\d{4}-W(0[1-9]|[1-4]\d|5[0-3])-[0-6]|month-\d{4}-(0[1-9]|1[0-2])|tab-\d{1,3})$/.test(page)) {
    const picker = document.querySelector('[aria-label="체험 계정"]');
    picker.value = 'manager';
    picker.dispatchEvent(new Event('change'));
    followPeer({ page, range: page.startsWith('week-') ? 'B2' : 'A1' });
    try {
      window.history.replaceState(null, '', location.href.split('#')[0]);
    } catch {}
    live.start();
  }
} else live?.resume();

if (staffHome && platform && !demo) {
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || event.source !== parent) return;
    const data = event.data;
    if (data?.type === 'staff-home:visibility') {
      live?.setVisible(data.visible === true);
      if (data.visible) window.dispatchEvent(new Event('resize'));
      return;
    }
    if (data?.type === 'staff-home:bookings') {
      bookings = data;
      showBookings(book, ws, data);
      workflow.setTeam(data.team);
      if (!ws?.edition && document.activeElement !== input) syncSelection();
      return;
    }
    if (data?.type !== 'staff-home:focus') return;
    const day = DAYS.findIndex((d) => d.id === data.day);
    if (day < 0 || !/^20\d\d-W(?:0[1-9]|[1-4]\d|5[0-3])$/.test(data.week)) return;
    if (dialog.open || $('staffDialog')?.open) {
      notice('열린 창을 닫고 다시 선택해 주세요.');
      return;
    }
    if (ws?.edition) ws.closeEditor(ws.edition[0], true);
    if (document.activeElement === input) input.blur();
    month = weekDays(data.week)[day];
    if (book.week !== data.week || book.index !== day) visitWeek(data.week, day);
    const col = ALL_ROOMS.indexOf(data.room) + 1;
    const row = Math.max(1, 1 + 2 * HOURS.indexOf(data.hour));
    if (col && book.week === data.week) {
      select([col, row, col, row], true);
      if (data.apply) workflow.comment();
    }
  });
  parent.postMessage({ type: 'staff-sheet:ready', month: book.monthId, week: book.week }, location.origin);
  if (book.week)
    parent.postMessage(
      { type: 'staff-sheet:date', week: book.week, day: DAYS[book.index].id },
      location.origin,
    );
}
