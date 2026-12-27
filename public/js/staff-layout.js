import { mountBookingTools } from './sheet-reservations.js';
// Account preference and temporary view are deliberately independent.
// Both staff views use one signed-in session, with one editor per account.
export const layouts = [
  ['classic', '예약표형', '교실별 예약 확인', 'calendar-days'],
  ['sheet', '시트형', '시간표 직접 편집', 'sheet'],
];
export function layoutFor(userType, value) {
  return userType === 'staff' && layouts.some(([id]) => id === value) ? value : 'classic';
}
export function layoutFields(userType, value) {
  return userType === 'staff' ? { staffLayout: layoutFor(userType, value) } : {};
}

export function registrationLayout(staff) {
  let choices = document.getElementById('reg-layout');
  if (!choices) {
    const anchor = document.getElementById('reg-usertype-wrap');
    if (!anchor) return;
    choices = document.createElement('fieldset');
    choices.id = 'reg-layout';
    choices.innerHTML =
      '<legend>직원 화면 테마</legend><div class="layout-choices">' +
      layouts
        .map(
          ([id, name, desc]) =>
            '<label><input type="radio" name="staff-layout" value="' +
            id +
            '"' +
            (id === 'classic' ? ' checked' : '') +
            '><span><span class="layout-mini mini-' +
            id +
            '" aria-hidden="true"><i></i></span><strong>' +
            name +
            '</strong><small>' +
            desc +
            '</small></span></label>',
        )
        .join('') +
      '</div><p>로그인하면 선택한 화면으로 시작합니다. 나중에 상단에서 바꿀 수 있어요.</p>';
    anchor.after(choices);
  }
  choices.hidden = choices.disabled = !staff;
  if (!staff) choices.querySelector('input').checked = true;
}

let workspace;
export function openStaffSlot(slot) {
  if (!workspace) return false;
  workspace.focus(slot);
  return true;
}

export function mountStaffLayout({ user, state, save, selectDate, notify, bookings }) {
  workspace?.dispose();
  workspace = null;
  if (user?.userType !== 'staff') return;
  const main = document.querySelector('body > main');
  const header = document.querySelector('body > header');
  if (!main || !header) return;
  const bar = document.createElement('div');
  bar.id = 'staff-layout';
  bar.innerHTML =
    '<div role="group" aria-label="직원 화면 테마">' +
    layouts
      .map(
        ([id, name, , icon]) =>
          '<button type="button" data-layout="' +
          id +
          '"><i data-lucide="' +
          icon +
          '"></i>' +
          name +
          '</button>',
      )
      .join('') +
    '</div><button type="button" class="layout-pin"></button>';
  header.append(bar);
  const pane = document.createElement('section');
  pane.id = 'staff-sheet-pane';
  pane.ariaLabel = '직원 시간표';
  main.append(pane);
  const pin = bar.querySelector('.layout-pin');
  const events = new AbortController();
  const opts = { signal: events.signal };
  let preferred = layoutFor(user.userType, user.staffLayout),
    mode,
    frame,
    ready = false,
    saving = false,
    queued;
  const date = () => ({ week: state.currentWeekId, day: state.activeDay });
  let last = date();
  function send(data) {
    if (ready) frame.contentWindow.postMessage(data, location.origin);
  }
  function openDate({ week, day }) {
    last = { week, day };
    selectDate(last);
  }
  const tools = mountBookingTools({
    state,
    bar,
    openDate,
    focus,
    send,
    signal: events.signal,
    api: bookings,
  });
  function focus(slot) {
    queued = slot;
    if (mode === 'classic') return choose('sheet');
    if (!ready) return;
    send({ type: 'staff-home:focus', ...slot });
    queued = null;
    if (slot.room) pane.scrollIntoView({ block: 'nearest' });
  }
  function showDefault() {
    const pinned = preferred === mode;
    pin.disabled = pinned || saving;
    pin.textContent = saving ? '저장 중…' : pinned ? '기본 화면' : '기본으로 설정';
    pin.title = pinned ? '로그인할 때 이 화면으로 시작합니다' : '로그인할 때 현재 화면으로 시작합니다';
    pin.classList.toggle('is-default', pinned);
    for (const button of bar.querySelectorAll('[data-layout]')) {
      button.setAttribute('aria-pressed', String(button.dataset.layout === mode));
    }
  }
  function choose(id) {
    if (id === mode) return;
    document.getElementById('lnav-backdrop')?.click();
    mode = layoutFor('staff', id);
    pane.hidden = mode !== 'sheet';
    document.body.dataset.staffView = mode;
    showDefault();
    if (mode === 'sheet' && !frame) {
      frame = document.createElement('iframe');
      frame.title = '직원 시트 편집기';
      frame.src = './v2/?' + new URLSearchParams({ surface: 'staff', ...date() });
      pane.append(frame);
    }
    send({ type: 'staff-home:visibility', visible: mode === 'sheet' });
    if (mode === 'sheet' && ready) {
      tools.refresh();
      if (queued) focus(queued);
    } else if (mode === 'classic') tools.close();
  }
  bar
    .querySelectorAll('[data-layout]')
    .forEach((button) => (button.onclick = () => choose(button.dataset.layout)));
  pin.onclick = async () => {
    if (saving || mode === preferred) return;
    const target = mode;
    saving = true;
    showDefault();
    try {
      await save(user.id, target);
      if (!bar.isConnected) return;
      preferred = user.staffLayout = target;
      notify('로그인 기본 화면을 저장했습니다.', 'success');
    } catch {
      if (bar.isConnected) notify('기본 화면을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.', 'error');
    } finally {
      saving = false;
      showDefault();
    }
  };
  window.addEventListener(
    'message',
    (e) => {
      if (
        !frame ||
        e.source !== frame.contentWindow ||
        e.origin !== location.origin ||
        state.currentUser !== user
      )
        return;
      const msg = e.data;
      if (msg?.type === 'staff-sheet:ready') {
        ready = true;
        tools.enable();
        tools.page(msg);
        send({ type: 'staff-home:visibility', visible: mode !== 'classic' });
        tools.refresh();
        if (queued && mode !== 'classic') focus(queued);
      } else if (msg?.type === 'staff-sheet:month' && ready && mode === 'sheet') {
        tools.page(msg);
      } else if (msg?.type === 'staff-sheet:details' && ready && mode === 'sheet') {
        tools.open(msg);
      } else if (msg?.type === 'staff-sheet:changed' && ready && mode === 'sheet') {
        bookings.reload();
      } else if (msg?.type === 'staff-sheet:date' && ready && mode !== 'classic' && !queued) {
        if (
          !/^20\d\d-W(0[1-9]|[1-4]\d|5[0-3])$/.test(msg.week) ||
          !['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].includes(msg.day)
        )
          return;
        tools.page(msg);
        if (last.week !== msg.week || last.day !== msg.day) openDate(msg);
        tools.refresh();
      }
    },
    opts,
  );
  window.addEventListener(
    'schedule:date',
    () => {
      const next = date();
      if (next.week === last.week && next.day === last.day) return;
      last = next;
      if (!frame) return;
      if (mode === 'classic') queued = next;
      else focus(next);
    },
    opts,
  );
  workspace = {
    focus,
    dispose() {
      events.abort();
      frame?.remove();
      pane.remove();
      bar.remove();
      delete document.body.dataset.staffView;
    },
  };
  const requested = new URLSearchParams(location.search).get('view');
  choose(requested ? layoutFor('staff', requested) : preferred);
  if (requested) {
    const url = new URL(location.href);
    url.searchParams.delete('view');
    history.replaceState(history.state, '', url);
  }
  window.lucide?.createIcons();
}
