import { ALL_ROOMS, DAYS, HOURS, DEFAULT_TEAMS } from '../js/constants.js';
import {
  parseCellContentAdvanced,
  resolveDepartmentByColor,
  formatIsoDate,
  DAY_INDEX_TO_ID,
} from '../js/sheet-parser.js';
import { addr, bounds, each } from './model.js';
import { interval } from './booking-range.js';
import { linkedActivity, weekDays } from './schedule.js';

// A selection identifies a single booking block, not an entire imported
// workbook. Only the selected, reviewed fields enter the booking queue.
export function bookingBlock(book, selection, locations, read, comment = false) {
  const s = book.sheets[book.index],
    [x, y] = selection,
    anchor = addr(x, y),
    cell = s.cells[anchor] || {};
  if (!comment && cell.strike) throw Error('취소선을 해제한 뒤 신청하세요.');
  const span = s.merges[anchor];
  const rect = span ? bounds(anchor, span) : selection;
  const date = book.week ? weekDays(book.week)[book.index] : null;
  const info =
    date && x && y ? { room: ALL_ROOMS[x - 1], dayId: DAYS[book.index].id } : locations?.get(anchor);
  if (!info) throw Error('월별 시간표나 주간 시간표에서 신청할 교실과 시간 칸을 선택하세요.');
  const slots = new Set();
  each(rect, (k, col, row) => {
    const position = locations?.get(k);
    if (date ? col !== x : position?.room !== info.room || position.dayId !== info.dayId)
      throw Error('하나의 교실과 요일을 선택하세요.');
    if (k !== anchor && s.cells[k]?.v) throw Error('내용이 있는 셀은 한 번에 하나씩 신청하세요.');
    slots.add(date ? HOURS[Math.floor((row - 1) / 2)] : position.hour);
  });
  const [baseYear, baseMonth] = date
    ? [date.getFullYear(), date.getMonth() + 1]
    : book.monthId.split('-').map(Number);
  const linked = date && !comment && linkedActivity(s, anchor);
  return {
    date: date && formatIsoDate(date),
    text: linked?.summary ?? String(read(s, x, y) ?? ''),
    activities: linked?.items,
    baseYear,
    baseMonth,
    room: info.room,
    dayId: info.dayId,
    interval: interval(book, locations, rect)?.label,
    fallbackHours: [...slots],
    sheetColor: cell.fill || '',
    deptInfo: resolveDepartmentByColor(cell.fill, info.room),
  };
}

export function expandBookings(block, text) {
  // The original cell may list other dates and rooms. Do not re-parse it
  // or a normalized title as a fresh multi-day booking in the weekly view.
  if (block.date && block.activities && text === block.text)
    return block.fallbackHours.flatMap((hour) =>
      block.activities.map((item) => ({ date: block.date, hour, room: block.room, ...item })),
    );
  const entries = parseCellContentAdvanced(text, block);
  const rows = new Map();
  for (const item of entries) {
    const dates = [];
    if (item.dateIso || block.date) dates.push(item.dateIso || block.date);
    else {
      // No date in a monthly cell means every occurrence of its weekday.
      if (/\d{1,2}\s*(?:[/.]|월)\s*\d{1,2}|[1-5]\s*주/.test(text))
        throw Error('입력한 날짜 또는 주차를 확인하세요.');
      const d = new Date(block.baseYear, block.baseMonth - 1, 1);
      while (d.getMonth() === block.baseMonth - 1) {
        if (DAY_INDEX_TO_ID[d.getDay()] === item.dayId) dates.push(formatIsoDate(d));
        d.setDate(d.getDate() + 1);
      }
    }
    for (const date of dates)
      for (const hour of item.hours) {
        const row = { date, hour, room: item.room, title: item.teamName, teacher: item.teacherName || '' };
        rows.set(JSON.stringify(row), row);
      }
  }
  return [...rows.values()].sort((a, b) => (a.date + a.hour).localeCompare(b.date + b.hour));
}

export function managersFor(state, room) {
  return state.managers[room] || [];
}
export function canReview(state, request) {
  return request.status === 'pending' && managersFor(state, request.room).includes(state.actor);
}

// Offline preview only. This fixture never sends a request to the server.
export function practiceSession(storageKey) {
  const people = { applicant: '신청 직원', manager: '담당 직원', admin: '관리자' };
  let actor = 'applicant';
  const initial = { managers: Object.fromEntries(ALL_ROOMS.map((r) => [r, ['manager']])), requests: [] };
  let records = initial;
  try {
    records = JSON.parse(localStorage.getItem(storageKey)) || initial;
  } catch {}
  function state() {
    return {
      actor,
      name: people[actor],
      people,
      teams: DEFAULT_TEAMS.map(({ id, name }) => ({ id, name, allowed: true })),
      admin: actor === 'admin',
      staff: true,
      managers: records.managers,
      requests: records.requests.filter(
        (r) => r.applicant_id === actor || records.managers[r.room]?.includes(actor),
      ),
    };
  }
  return {
    offline: true,
    initial: state(),
    async call(action, p = {}) {
      const current = state();
      if (['discussions', 'comment', 'resolve', 'reopen'].includes(action)) {
        records.threads ??= {};
        const threads = (records.threads[p.sheet] ??= []);
        let t = threads.find((t) => t.address === p.address);
        if (action === 'comment') {
          if (!p.message?.trim()) throw Error('댓글 내용을 입력하세요.');
          if (!t) {
            t = { address: p.address, resolved: false, messages: [] };
            threads.push(t);
          }
          t.messages.push({
            name: people[actor],
            uid: actor,
            text: p.message.trim(),
            at: new Date().toISOString(),
          });
          t.resolved = false;
        } else if (action !== 'discussions' && t) t.resolved = action === 'resolve';
        if (action !== 'discussions') {
          try {
            localStorage.setItem(storageKey, JSON.stringify(records));
          } catch {}
        }
        return { actor, staff: true, threads: structuredClone(threads) };
      }
      if (action === 'switch') actor = p.id;
      if (action === 'assign' && current.admin) {
        if (!p.staff.length && records.requests.some((r) => r.room === p.room && r.status === 'pending'))
          throw Error('대기 중인 신청의 담당자를 지정하세요.');
        records.managers[p.room] = p.staff;
      }
      if (action === 'submit') {
        for (const item of p.items) {
          if (!records.managers[item.room]?.length) throw Error('교실 담당자가 없습니다.');
          records.requests.unshift({
            ...item,
            team_name: current.teams.find((t) => t.id === item.teamId)?.name,
            id: crypto.randomUUID(),
            on_date: item.date,
            status: 'pending',
            applicant_id: actor,
            applicant: people[actor],
          });
        }
      }
      if (['cancel', 'approve', 'reject'].includes(action)) {
        const r = records.requests.find((r) => r.id === p.id);
        if (
          !r ||
          r.status !== 'pending' ||
          (action === 'cancel' ? r.applicant_id !== actor : !canReview(current, r))
        )
          throw Error('처리 권한이 없습니다.');
        if (
          action === 'approve' &&
          records.requests.some(
            (a) =>
              a.status === 'approved' && a.room === r.room && a.on_date === r.on_date && a.hour === r.hour,
          )
        )
          throw Error('이미 확정된 예약이 있습니다. 기존 예약과 대기 신청을 유지했습니다.');
        r.status = { approve: 'approved', cancel: 'cancelled', reject: 'rejected' }[action];
      }
      try {
        localStorage.setItem(storageKey, JSON.stringify(records));
      } catch {}
      return state();
    },
  };
}
