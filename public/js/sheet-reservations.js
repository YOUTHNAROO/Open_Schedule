import { ALL_ROOMS, DAYS, HOURS } from './constants.js';
import { getWeekId } from './utils.js';

// Only calendar coordinates cross the frame boundary. The host owns the
// current account, subscriptions, reservation details and privileged actions.
export function dayForDate(value) {
  if (!/^20\d\d-\d\d-\d\d$/.test(value)) return;
  const date = new Date(value + 'T12:00:00');
  if (isNaN(date) || date.getDate() !== Number(value.slice(-2))) return;
  return { week: getWeekId(date), day: DAYS[(date.getDay() + 6) % 7].id };
}

export function bookingStatus(res, waiting, holiday, block) {
  const comments = res?.comments?.filter((c) => !c.isLog).length || 0;
  const label = res
    ? res.isDeptBlock
      ? '부서 관리'
      : res.isFixed
        ? '고정'
        : res.status === 'pending'
          ? '승인 대기'
          : '예약'
    : '';
  return [
    label,
    res?.memo && '메모',
    res?.note && '사유',
    comments && '댓글 ' + comments,
    waiting && '대기 ' + waiting,
    holiday?.label,
    block && '전용',
  ]
    .filter(Boolean)
    .join(' · ');
}

export function mountBookingTools({ state, bar, openDate, focus, send, signal, api }) {
  const $ = (id) => document.getElementById(id);
  const dialog = document.createElement('dialog');
  dialog.id = 'sheet-bookings';
  dialog.ariaLabel = '예약 관리';
  dialog.innerHTML = `
    <header><strong>예약 관리</strong><button type="button" data-close>닫기</button></header>
    <div class="booking-controls">
      <input type="date" aria-label="예약 날짜" min="2000-01-01" max="2099-12-31">
      <select data-cs="native" aria-label="예약 교실"></select>
      <button type="button" data-star>☆</button>
    </div>
    <nav><button type="button" data-list>예약 현황</button>
      <button type="button" data-tools>활동단 · 로그 · 관리</button></nav>
    <section data-rows></section>
    <section data-extra hidden>
      <div class="booking-actions"><button data-action="btn-archive">과거 기록</button>
        <button data-action="btn-export">주간 엑셀 저장</button></div>
    </section>`;
  const find = (sel) => dialog.querySelector(sel);
  const date = find('input'),
    room = find('select'),
    star = find('[data-star]');
  const rows = find('[data-rows]'),
    extra = find('[data-extra]');
  const side = $('right-side-panel'),
    home = side.parentNode,
    anchor = side.nextSibling;
  const launch = document.createElement('button');
  launch.type = 'button';
  launch.hidden = true;
  launch.className = 'sheet-manage';
  launch.textContent = '예약 관리';
  launch.setAttribute('aria-haspopup', 'dialog');
  bar.querySelector('.layout-pin').before(launch);
  document.body.append(dialog);
  let month = '',
    weekly = false;
  let hour = '',
    endHour = '',
    availableDates = [],
    lastSent = '';
  function close() {
    if (side.parentNode === extra) home.insertBefore(side, anchor);
    dialog.close();
  }
  signal.addEventListener('abort', () => {
    close();
    dialog.remove();
    if (state.selectedReservationContext) window.closeReservationDetails();
  });
  function tab(tools) {
    rows.hidden = tools;
    extra.hidden = !tools;
    find('[data-list]').ariaPressed = String(!tools);
    find('[data-tools]').ariaPressed = String(tools);
    if (tools) extra.append(side);
    else if (side.parentNode === extra) home.insertBefore(side, anchor);
  }
  function rooms(selected) {
    room.replaceChildren(new Option('전체 교실', ''), new Option('★ 즐겨찾기', '*'));
    for (const name of ALL_ROOMS)
      room.append(new Option((state.favoriteRooms.includes(name) ? '★ ' : '') + name, name));
    room.value = selected;
    star.disabled = !selected || selected === '*';
    const favorite = state.favoriteRooms.includes(selected);
    star.textContent = favorite ? '★' : '☆';
    star.ariaPressed = String(favorite);
    star.title = star.ariaLabel = star.disabled
      ? '교실을 선택하세요'
      : favorite
        ? '즐겨찾기 해제'
        : '즐겨찾기 추가';
  }
  function action(text, handler) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.onclick = handler;
    return button;
  }
  function ready() {
    const day = api.date();
    return day && state.reservationsLoaded === day && state.requestsLoaded === day;
  }
  function entries() {
    const list = [];
    for (const time of HOURS)
      for (const name of ALL_ROOMS) {
        const key = time + '-' + name;
        const res = state.reservations[key],
          waiting = state.requests[key]?.length || 0;
        const holiday = api.holiday(time, name),
          block = api.block(time, name);
        const status = bookingStatus(res, waiting, holiday, block);
        list.push({ room: name, hour: time, status, res, waiting, holiday, block });
      }
    return list;
  }
  function refresh() {
    if (document.body.dataset.staffView !== 'sheet') return;
    const loaded = ready();
    const list = loaded ? entries() : [];
    const markers = list
      .filter((e) => e.status)
      .map(({ room, hour, status, res }) => ({
        room,
        hour,
        status,
        title: res?.lessonName || res?.teamName || '',
        color: res?.sheetColor || '',
      }));
    const data = { type: 'staff-home:bookings', date: api.date(), markers, team: state.sheetTeamId };
    const hash = JSON.stringify(data);
    if (hash !== lastSent) {
      send(data);
      lastSent = hash;
    }
    if (!dialog.open) return;
    rows.replaceChildren();
    const buttons = document.createElement('div');
    buttons.className = 'booking-actions';
    for (const value of availableDates) {
      const b = action(value.slice(5).replace('-', '/'), () => setDate(value));
      b.ariaPressed = String(value === date.value);
      buttons.append(b);
    }
    if (hour)
      buttons.append(
        action('전체 시간', () => {
          hour = '';
          refresh();
        }),
      );
    if (buttons.childElementCount) rows.append(buttons);
    if (!loaded || date.value !== api.date()) {
      rows.append(
        state.scheduleLoadError === date.value
          ? action('예약 조회 실패 · 다시 불러오기', api.reload)
          : '예약을 불러오고 있습니다.',
      );
      return;
    }
    const visible = list.filter(
      (e) =>
        (!hour || (e.hour >= hour && e.hour <= endHour)) &&
        (room.value === '*' ? state.favoriteRooms.includes(e.room) : !room.value || room.value === e.room) &&
        (e.status || room.value),
    );
    if (!visible.length)
      rows.append(
        room.value === '*'
          ? '즐겨찾기한 교실이 없습니다.'
          : '예약이 없습니다. 교실을 선택하면 빈 시간도 볼 수 있습니다.',
      );
    for (const entry of visible) {
      const { room: name, hour: time, status, res, waiting, holiday, block } = entry;
      const row = document.createElement('article');
      const info = document.createElement('div');
      const when = document.createElement('small');
      when.textContent = time + ' · ' + name + ' · ' + (status || '예약 가능');
      const label = document.createElement('strong');
      label.textContent = [
        res?.lessonName || res?.teamName,
        res?.leaderName || res?.userName,
        holiday?.content,
        block?.note,
      ]
        .filter(Boolean)
        .join(' · ');
      info.append(when, label);
      for (const [caption, value] of [
        ['사유', res?.note],
        ['메모', res?.memo],
      ]) {
        if (!value) continue;
        const line = document.createElement('p');
        line.textContent = caption + ' · ' + value;
        info.append(line);
      }
      row.append(info);
      if (res)
        row.append(
          action('상세', () => {
            close();
            api.details(time, name);
          }),
        );
      if (waiting)
        row.append(
          action('대기 ' + waiting, () => {
            close();
            api.queue(time, name);
          }),
        );
      if (!holiday && (!res || res.isDeptBlock))
        row.append(
          action('신청', () => {
            close();
            focus({ ...dayForDate(date.value), room: name, hour: time, apply: true });
          }),
        );
      rows.append(row);
    }
  }
  function setDate(value) {
    const day = dayForDate(value);
    if (!day) {
      date.value = api.date();
      return;
    }
    date.value = value;
    const changed = value !== api.date();
    openDate(day);
    if (weekly && changed) focus(day);
    refresh();
    rows.scrollTop = 0;
  }
  function open(slot = {}) {
    const dates = Array.isArray(slot.dates)
      ? slot.dates.filter((d) => typeof d === 'string' && dayForDate(d)).slice(0, 5)
      : [];
    const name = ALL_ROOMS.includes(slot.room) ? slot.room : '';
    hour = HOURS.includes(slot.hour) ? slot.hour : '';
    endHour = HOURS.includes(slot.endHour) && slot.endHour > hour ? slot.endHour : hour;
    availableDates = dates.length > 1 ? dates : [];
    const current = api.date();
    const fallback = month && !current.startsWith(month) ? month + '-01' : current;
    const value = dates.includes(current) ? current : dates[0] || fallback;
    if (
      dates.length === 1 &&
      hour === endHour &&
      ready() &&
      value === api.date() &&
      state.reservations[hour + '-' + name]
    ) {
      api.details(hour, name);
      return;
    }
    rooms(name);
    tab(false);
    dialog.showModal();
    setDate(value);
  }
  launch.onclick = () => open();
  find('[data-close]').onclick = close;
  dialog.oncancel = (e) => {
    e.preventDefault();
    close();
  };
  dialog.onclick = (e) => {
    if (
      e.target === dialog &&
      (e.offsetX < 0 || e.offsetY < 0 || e.offsetX > dialog.clientWidth || e.offsetY > dialog.clientHeight)
    )
      close();
  };
  find('[data-list]').onclick = () => tab(false);
  find('[data-tools]').onclick = () => tab(true);
  for (const b of dialog.querySelectorAll('[data-action]'))
    b.onclick = () => {
      close();
      $(b.dataset.action).click();
    };
  extra.addEventListener(
    'click',
    (e) => {
      if (e.target.closest('#btn-add-fixed,#btn-room-block,#btn-reset,a')) close();
      if (e.target.closest('#team-selectors button'))
        queueMicrotask(() => {
          state.sheetTeamId = state.selectedTeamId;
          refresh();
        });
    },
    true,
  );
  date.onchange = () => setDate(date.value);
  room.onchange = () => {
    rooms(room.value);
    hour = '';
    refresh();
  };
  star.onclick = async () => {
    if (!ALL_ROOMS.includes(room.value)) return;
    star.disabled = true;
    await api.favorite(room.value);
    rooms(room.value);
    refresh();
  };
  window.addEventListener('schedule:rows', refresh, { signal });
  return {
    open,
    close,
    page(msg) {
      weekly = !!msg.week;
      month = !weekly && /^20\d\d-(0[1-9]|1[0-2])$/.test(msg.month) ? msg.month : '';
    },
    enable() {
      launch.hidden = false;
    },
    refresh: () => {
      lastSent = '';
      refresh();
    },
  };
}
