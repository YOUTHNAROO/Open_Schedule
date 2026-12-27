import test from 'node:test';
import assert from 'node:assert/strict';
import { dayForDate, bookingStatus } from '../public/js/sheet-reservations.js';
import { selectedBooking } from '../public/v2/booking-details.js';
import { weeklyBook } from '../public/v2/schedule.js';

test('예약 날짜를 ISO 주차로 변환하고 잘못된 날짜는 무시한다', () => {
  assert.deepEqual(dayForDate('2027-01-01'), { week: '2026-W53', day: 'fri' });
  for (const bad of ['2026-02-29', '2025-02-30', '2026-12-32', '2026-13-01', '2026-11', '']) {
    assert.equal(dayForDate(bad), undefined);
  }
});

test('월별 셀은 해당하는 날짜를 모두 제시하고 다음 달로 넘기지 않는다', () => {
  const sheet = { monthId: '2026-11', index: 0, sheets: [{ merges: { C6: [1, 4] } }] };
  const pos = new Map([
    ['C6', { dayId: 'mon', room: '건강나루', hour: '09:00' }],
    ['C9', { hour: '10:00' }],
  ]);
  assert.deepEqual(selectedBooking(sheet, pos, [2, 5, 2, 5]), {
    dates: ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30'],
    room: '건강나루',
    hour: '09:00',
    endHour: '10:00',
  });
  assert.equal(selectedBooking(sheet, pos, [0, 2, 0, 2]), undefined);
});

test('주간 셀은 선택한 날짜와 시간으로 연결하고 반 시간 단위도 해당 시간에 매핑한다', () => {
  const week = weeklyBook('2026-W48');
  for (const y of [3, 4]) {
    assert.deepEqual(selectedBooking(week, null, [4, y, 4, y]), {
      dates: ['2026-11-23'],
      room: '소리나루',
      hour: '10:00',
      endHour: '10:00',
    });
  }
  assert.equal(selectedBooking(week, null, [0, 1, 0, 1]), undefined);
  assert.equal(selectedBooking(week, null, [2, 0, 2, 0]), undefined);
});

test('시트에 보낼 상태는 메모와 댓글의 존재만 표시하고 본문과 변경 로그는 제외한다', () => {
  const status = bookingStatus(
    { note: '설명', memo: '준비물', comments: [{ text: '본문' }, { isLog: true }] },
    2,
  );
  assert.equal(status, '예약 · 메모 · 사유 · 댓글 1 · 대기 2');
  assert.equal(bookingStatus(null, 0, { label: '휴일' }, {}), '휴일 · 전용');
  assert.equal(bookingStatus({ isFixed: true }, 0), '고정');
  assert.equal(bookingStatus(null, 0), '');
});
