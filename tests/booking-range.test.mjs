import test from 'node:test';
import assert from 'node:assert/strict';
import { activityColor, colorEdits } from '../public/v2/activity.js';
import { addr, preview, timetable } from '../public/v2/model.js';
import { applyBookingDrag, planBookingDrag } from '../public/v2/booking-range.js';
import { weeklyBook, weekPreview } from '../public/v2/schedule.js';
import { bookingBlock, expandBookings } from '../public/v2/requests.js';
import { applyOverrides, archiveWeek, weeklyOverrides } from '../public/v2/archive.js';

const read = (s, x, y) => s.cells[addr(x, y)]?.v;
const drag = (y, bottom, end) => ({
  from: [1, y, 1, bottom],
  target: [1, bottom + 1, 1, end],
  vertical: true,
});

test('활동 색은 날짜·시간·강사와 관계없이 일정하고 수식과 숫자는 제외한다', () => {
  assert.equal(activityColor('11/2 10~12시 배드민턴 (홍길동)'), '#b6d7a8');
  assert.equal(activityColor('독서 모임'), activityColor('1·3주 독서모임 (김강사)'));
  assert.notEqual(activityColor('배드민턴'), activityColor('요가'));
  for (const value of ['', '10:00', '월요일', '1교시', '123', '=SUM(A1:A2)'])
    assert.equal(activityColor(value), '');
});

test('기존 활동의 색과 직접 정한 색을 우선하고 자동 색만 수정·삭제한다', () => {
  const book = weeklyBook('2026-W45'),
    s = book.sheets[0];
  const original = { cells: { F3: { v: '달리기 (강사)', fill: '#91d8cc' } } };
  s.cells.B2 = { v: '11/2 달리기' };
  s.cells.C2 = { v: '요가', fill: '#c0ffee' };
  s.cells.D2 = { v: '다힘' };
  colorEdits(book, {}, null, () => original);
  assert.equal(s.cells.B2.fill, '#91d8cc');
  assert.deepEqual(s.cells.C2, { v: '요가', fill: '#c0ffee' });
  assert.equal(s.cells.D2.color, '#ffffff');
  assert.equal(s.cells.A1.autoFill, undefined);
  const prev = structuredClone(s.cells);
  s.cells.B2.v = '';
  s.cells.D2.v = '요가';
  colorEdits(book, prev);
  assert.equal(s.cells.B2, undefined);
  assert.equal(s.cells.D2.color, undefined);
  assert.equal(s.cells.D2.fill, '#c0ffee'); // 같은 시트에서 직접 정한 요가 색
});

test('주간 드래그를 반복해도 연속 일정 하나로 보이고 신청은 시간당 한 건이다', () => {
  const base = weeklyBook('2026-W45'),
    book = structuredClone(base),
    s = book.sheets[0];
  s.cells.B2 = { v: '배드민턴', note: '강당 사용' };
  colorEdits(book, base.sheets[0].cells);
  applyBookingDrag(s, planBookingDrag(book, null, drag(1, 1, 4)));
  const plan = planBookingDrag(book, null, drag(1, 4, 6));
  applyBookingDrag(s, plan);
  assert.deepEqual(s.merges, { B2: [1, 6] });
  assert.equal(s.cells.B2.note, '강당 사용');
  assert.equal(s.cells.B2.fill, '#b6d7a8');
  assert.equal(s.cells.B3, undefined);
  const restored = applyOverrides(base, weeklyOverrides(base, book));
  assert.deepEqual(weekPreview(restored, read), [['11.02 월', '09:00 – 12:00', '체육관', '배드민턴']]);
  const block = bookingBlock(restored, plan.rect, null, read);
  assert.equal(block.interval, plan.label);
  assert.deepEqual(
    expandBookings(block, block.text).map((r) => r.hour),
    ['09:00', '10:00', '11:00'],
  );
});

test('월별 양식의 빈 병합 칸을 이어 날짜·강사는 유지하고 직접 입력한 시간도 연장한다', () => {
  const s = timetable('2026년 11월'),
    locations = new Map();
  const book = { monthId: '2026-11', index: 0, sheets: [s] };
  s.cells.A3.v = '09:00~09:50';
  s.cells.A5.v = '10:00~10:50';
  delete s.cells.A4;
  delete s.cells.A6;
  s.merges.A3 = s.merges.A5 = s.merges.B3 = s.merges.B5 = [1, 2];
  s.cells.B3 = { v: '11/2 09~10시 창의 미술 (홍길동)', fill: '#ffffff' };
  s.cells.B5 = { fill: '#ffffff' };
  preview(s, read, (x, y, pos) => locations.set(addr(x, y), pos));
  colorEdits(book, {}, locations);
  const plan = planBookingDrag(book, locations, drag(2, 3, 5));
  applyBookingDrag(s, plan);
  assert.equal(s.merges.B5, undefined);
  assert.equal(s.cells.B3.v, '11/2 09:00~11:00 창의 미술 (홍길동)');
  assert.equal(s.cells.B3.fill, '#fff2cc');
  assert.equal(s.cells.A1.autoFill, undefined);
  const block = bookingBlock(book, plan.rect, locations, read);
  assert.deepEqual(
    expandBookings(block, block.text),
    ['09:00', '10:00'].map((hour) => ({
      date: '2026-11-02',
      room: '체육관',
      title: '창의 미술',
      teacher: '홍길동',
      hour,
    })),
  );
  assert.deepEqual(
    preview(s, read).datedReservations.map((r) => r.hour),
    ['09:00', '10:00'],
  );
  assert.throws(() => planBookingDrag(book, locations, drag(2, 5, 31)));
});

test('다른 활동·메모·부서색·가로 병합에 걸리면 아무것도 바꾸지 않는다', () => {
  const book = weeklyBook('2026-W45'),
    s = book.sheets[0];
  s.cells.B2 = { v: '피아노' };
  for (const c of [{ v: '다른 수업' }, { note: '보호' }, { fill: '#fff2cc' }, { v: '=1+2' }]) {
    s.cells.B4 = c;
    const before = structuredClone(s);
    assert.throws(() => planBookingDrag(book, null, drag(1, 1, 5)), /B4/);
    assert.deepEqual(s, before);
  }
  delete s.cells.B4;
  s.merges.B4 = [2, 1];
  assert.throws(() => planBookingDrag(book, null, drag(1, 1, 5)), /병합/);
});

test('30분부터 마지막 칸까지 드래그하면 걸치는 두 시간을 신청한다', () => {
  const book = weeklyBook('2026-W45'),
    s = book.sheets[0];
  s.cells.B25 = { v: '연습' };
  const plan = planBookingDrag(book, null, drag(24, 24, 26));
  assert.equal(plan.label, '20:30 – 22:00');
  applyBookingDrag(s, plan);
  const block = bookingBlock(book, plan.rect, null, read);
  assert.deepEqual(
    expandBookings(block, block.text).map((r) => r.hour),
    ['20:00', '21:00'],
  );
});

test('숫자·수식·여러 칸·가로 드래그는 일반 자동 채우기로 넘긴다', () => {
  const book = weeklyBook('2026-W45'),
    s = book.sheets[0];
  for (const v of ['1', '=SUM(E1:E5)', '월요일']) {
    s.cells.B2 = { v };
    assert.equal(planBookingDrag(book, null, drag(1, 1, 4)), undefined);
  }
  s.cells.B2 = { v: '미술' };
  assert.equal(planBookingDrag(book, null, drag(1, 2, 4)), undefined);
  assert.equal(planBookingDrag(book, null, { ...drag(1, 1, 4), vertical: false }), undefined);
});

test('주간표에서 연결 시간을 늘려도 월별 원문과 다른 날짜의 신청은 그대로 둔다', () => {
  const s = timetable('2026년 11월');
  const v = '11/2 9~10시 농구\n\n11/9 10~11시 미술';
  s.cells.B3 = { v };
  const book = archiveWeek('2026-W45', [{ i: 0, month: '2026-11' }], () => s);
  const plan = planBookingDrag(book, null, drag(1, 2, 6));
  applyBookingDrag(book.sheets[0], plan);
  assert.equal(book.sheets[0].cells.B2.v, v);
  assert.equal(s.cells.B3.v, v);
  const block = bookingBlock(book, plan.rect, null, read);
  assert.deepEqual(
    expandBookings(block, block.text).map((e) => [e.date, e.hour, e.title]),
    [
      ['2026-11-02', '09:00', '농구'],
      ['2026-11-02', '10:00', '농구'],
      ['2026-11-02', '11:00', '농구'],
    ],
  );
});
