import { icons } from './vendor/icons.js';
import { monthName } from './model.js';
import {
  getWeekId,
  weekDays,
  formatWeekLabel,
  monthWeeks,
  calendarDays,
  monthKey,
  dateLabel,
  DAYS,
} from './schedule.js';

// The full local editor lives at /v2/?mode=full. Profiles control UI, not access rights.
const params = new URLSearchParams(location.search);
export const platform = params.get('mode') !== 'full';
export const embedded = window.parent !== window;
export const staffHome = embedded && params.get('surface') === 'staff';
export const demo = params.has('demo') || location.protocol === 'file:';
const $ = (id) => document.getElementById(id);
function button(action, title, label, icon) {
  const b = document.createElement('button');
  b.dataset.do = action;
  b.title = title;
  b.ariaLabel = title;
  if (icon) b.innerHTML = '<svg class="ico" viewBox="0 0 24 24"><g>' + icons[icon] + '</g></svg>';
  if (label) b.append(document.createTextNode(label));
  return b;
}
export function setupPlatform() {
  document.body.classList.add('platform');
  if (embedded) document.body.classList.add('embedded');
  $('header').hidden = true;
  $('collapse').hidden = true;
  const sidebar = document.createElement('section');
  sidebar.id = 'dates';
  sidebar.innerHTML =
    '<div id="monthbar"></div><div id="calendar"></div><div id="current-week"></div><div class="week-head">주차 선택</div><div id="weeks"></div>';
  const area = document.createElement('section');
  area.id = 'workspace';
  const top = document.createElement('div');
  top.id = 'platform-title';
  const standalone = document.createElement('div');
  standalone.id = 'appbar';
  const daybar = document.createElement('div');
  daybar.id = 'daybar';
  standalone.innerHTML =
    '<span class="brand"><svg viewBox="0 0 24 24" class="ico">' +
    icons.table_chart +
    '</svg></span><strong>유스나루</strong><span class="app-sep"></span>공간 예약 관리';
  standalone.append(button('shortcut', '단축키 안내', '단축키', 'keyboard'));
  const heading = document.createElement('div');
  heading.id = 'heading';
  heading.innerHTML = '<strong id="period"></strong><span id="save-status"></span>';
  const left = button('dates', '월 · 주차 선택', null, 'table_rows');
  left.id = 'toggle-dates';
  top.append(
    left,
    heading,
    button('파일', '파일', '파일', 'folder_open'),
    button('preview', '예약 미리보기', '예약 미리보기', 'visibility'),
  );
  const surface = document.createElement('div');
  surface.id = 'surface';
  surface.append(daybar, $('tools'), $('formula'), $('canvas'), document.querySelector('footer'));
  area.append(top, surface);
  const wrap = document.createElement('div');
  wrap.id = 'layout';
  wrap.append(sidebar, area);
  const cover = button('hideDates', '달력 닫기');
  cover.id = 'cover';
  document.body.prepend(standalone, wrap, cover);
  $('tab-actions').replaceChildren();
  $('tab-scroll').replaceChildren();
  $('side-toggle').replaceChildren();
  if (embedded && !staffHome) {
    const exit = button('backToAdmin', '관리자 메뉴로 돌아가기', '관리자 메뉴', 'keyboard_arrow_left');
    exit.id = 'back-admin';
    sidebar.prepend(exit);
  }
  $('current-week').append(button('today', '이번 주로 이동', '이번 주로 이동', 'table_rows'));
  const leftMonth = button('monthBack', '이전 달', null, 'keyboard_arrow_left');
  const rightMonth = button('monthNext', '다음 달', null, 'keyboard_arrow_right');
  const picker = document.createElement('input');
  picker.type = 'month';
  picker.id = 'month-picker';
  picker.ariaLabel = '연월 선택';
  picker.min = '1900-01';
  picker.max = '9999-12';
  const month = document.createElement('label');
  month.innerHTML = '<span id="month-name"></span>';
  month.append(picker);
  month.append(document.createElement('i'));
  picker.onclick = () => {
    try {
      picker.showPicker?.();
    } catch {}
  };
  $('monthbar').append(leftMonth, month, rightMonth);
  $('formula').insertAdjacentHTML('beforeend', '<div id="location"></div>');
  const status = document.createElement('span');
  status.id = 'interval';
  $('tab-actions').append(status);
}
export function renderDates(month, week, book, saved) {
  const now = new Date(),
    day = book.week ? weekDays(week)[book.index] : null;
  $('month-name').textContent = monthName(month);
  $('month-picker').value = monthKey(month);
  const weeks = $('weeks'),
    cal = $('calendar');
  weeks.replaceChildren();
  cal.replaceChildren();
  for (const d of DAYS) {
    const h = document.createElement('span');
    h.textContent = d.label;
    cal.append(h);
  }
  for (const date of calendarDays(month)) {
    const iso = getWeekId(date);
    const b = button('date:' + date.getTime(), monthName(date) + ' ' + date.getDate() + '일', date.getDate());
    b.classList.toggle('other', month.getMonth() !== date.getMonth());
    b.classList.toggle('week', !!book.week && iso === week);
    b.classList.toggle('today', date.toDateString() === now.toDateString());
    b.classList.toggle('active', date.toDateString() === day?.toDateString());
    cal.append(b);
  }
  for (const row of monthWeeks(month)) {
    const b = button('week:' + row.id, row.label + ' ' + row.range);
    b.classList.toggle('active', week === row.id && !!book.week);
    b.innerHTML = '<strong>' + row.label + '</strong><small>' + row.range + '</small>';
    weeks.append(b);
  }
  $('period').textContent = book.week ? formatWeekLabel(week) + ' 시간표' : book.title;
  statusText(book, saved);
  const bar = $('daybar');
  bar.replaceChildren();
  for (const [i, s] of book.sheets.entries()) {
    const b = button('tab:' + i, s.name);
    if (book.week)
      b.innerHTML = '<b>' + DAYS[i].label + '</b><span>' + dateLabel(weekDays(week)[i]) + '</span>';
    else b.textContent = s.name;
    if (i === book.index) b.className = 'active';
    bar.append(b);
  }
  $('interval').textContent = book.week ? '공간 23개   ·   30분 단위' : book.sheets[book.index].name;
  bar.querySelector('.active')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}
export function statusText(book, saved) {
  $('save-status').textContent =
    (book.sample ? '예시 · ' : book.tab != null ? '원본 사본 · ' : '') +
    (saved ? '이 기기에 저장됨' : '기기 저장 실패');
  $('save-status').classList.toggle('failed', !saved);
}
