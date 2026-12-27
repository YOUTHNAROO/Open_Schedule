import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  addr,
  coords,
  blank,
  merge,
  unmerge,
  asTSV,
  parseTSV,
  offsetFormula,
  paste,
  calculate,
  timetable,
  preview,
} from '../public/v2/model.js';
import {
  weeklyBook,
  weekPreview,
  fillFromReservations,
  monthWeeks,
  calendarDays,
  getWeekId,
  weekDays,
} from '../public/v2/schedule.js';
import { loadFile, exportFile } from '../public/v2/workbook.js';
import { platformTools, platformMenus } from '../public/v2/features.js';

const require = createRequire(import.meta.url);
globalThis.window = globalThis;
const Parser = require('../public/v2/vendor/parser.min.js');
const Excel = require('../public/v2/vendor/exceljs.min.js');

test('시트 좌표와 TSV의 탭·인용부호·여러 줄 유지', () => {
  for (const [x, y] of [
    [0, 0],
    [25, 20],
    [26, 3],
    [200, 12],
  ])
    assert.deepEqual(coords(addr(x, y)), [x, y]);
  const s = blank('시트1');
  s.cells.A1 = { v: '진로\n탐색' };
  s.cells.B1 = { v: '"가"\t나' };
  assert.deepEqual(parseTSV(asTSV(s, [0, 0, 1, 0])), [['진로\n탐색', '"가"\t나']]);
  assert.equal(offsetFormula('=SUM(A1:$C1)+$D$1', 1, 2), '=SUM(B3:$C3)+$D$1');
  paste(s, [1, 2, 1, 2], 'a\tb\nc\td');
  assert.equal(s.cells.C4.v, 'd');
});
test('다른 셀의 내용을 덮는 병합 거부, 분리 및 붙여넣기 범위 확인', () => {
  const s = blank('시트1');
  s.cells.A1 = { v: '수업' };
  s.cells.A2 = { v: '모임' };
  assert.throws(() => merge(s, [0, 0, 0, 1]));
  assert.equal(s.cells.A2.v, '모임');
  delete s.cells.A2;
  merge(s, [0, 0, 0, 1]);
  assert.throws(() => paste(s, [0, 0, 0, 1], 'a\nb'));
  unmerge(s, 'A1');
  assert.equal(s.cells.A1.v, '수업');
  assert.throws(() => paste(s, [25, 0, 25, 0], 'a\tb'));
});
test('수식 범위, 중첩 참조, 다른 시트 참조', () => {
  const s = blank('Test'),
    t = blank('Next');
  s.cells = {
    A1: { v: '2' },
    B1: { v: '3' },
    C1: { v: '=SUM(A1:B1)' },
    D1: { v: '=C1*2' },
    E1: { v: '=AVERAGE(A1:B1)' },
  };
  t.cells.B2 = { v: '=Test!D1' };
  const read = calculate([s, t], Parser);
  assert.equal(read(s, 2, 0), 5);
  assert.equal(read(s, 3, 0), 10);
  assert.equal(read(s, 4, 0), 2.5);
  assert.equal(read(t, 1, 1), 10);
});
test('연말 주차는 양쪽 월에 같은 키로 존재하고 월요일부터 일요일까지 표시', () => {
  const dec = monthWeeks(new Date(2026, 11, 1)),
    jan = monthWeeks(new Date(2027, 0, 1));
  assert.equal(dec.at(-1).id, jan[0].id);
  assert.equal(jan[0].id, '2026-W53');
  assert.equal(jan[0].label, '12월 5주차');
  const dates = weekDays(jan[0].id);
  assert.equal(dates[0].getDay(), 1);
  assert.equal(dates.at(-1).getDay(), 0);
  for (const d of dates) assert.equal(getWeekId(d), '2026-W53');
  assert.equal(calendarDays(new Date(2026, 2, 1)).length, 42);
});
test('주간 양식은 7일, 23실, 30분 단위이며 취소선은 미리보기에서 제외', () => {
  const book = weeklyBook('2026-W53');
  assert.equal(book.sheets.length, 7);
  const s = book.sheets[0];
  assert.equal(s.cols, 24);
  assert.equal(s.rows, 27);
  s.cells.B2 = { v: '연습' };
  s.cells.C2 = { v: '취소', strike: true };
  merge(s, [1, 1, 1, 3]);
  s.cells.X27 = { v: '마감' };
  const rows = weekPreview(book, calculate(book.sheets, Parser));
  assert.deepEqual(rows[0], ['12.28 월', '09:00 – 10:30', '체육관', '연습']);
  assert.equal(rows.length, 2);
  assert.equal(rows[1][1], '21:30 – 22:00');
});
test('관리자 화면에서 전달된 예약만 1시간 단위로 변환', () => {
  const book = fillFromReservations('2026-W53', [
    { day: 'sun', room: '건강나루', hour: '13:00', title: '자율 활동' },
    { day: 'bad' },
  ]);
  assert.deepEqual(weekPreview(book, calculate(book.sheets, Parser)), [
    ['01.03 일', '13:00 – 14:00', '건강나루', '자율 활동'],
  ]);
});
test('기존 월별 파서와 편집기 시간표 호환', () => {
  const s = timetable('2026년 12월', true);
  const data = preview(s, calculate([s], Parser));
  assert.ok(data.commonSchedules.some((row) => row.room === '체육관' && row.dayId === 'mon'));
});
test('Excel 저장 후 재수입하면 날짜와 병합, 수식, 색상 유지', async () => {
  const doc = weeklyBook('2026-W53');
  doc.sheets[0].cells.B2 = { v: '연습', fill: '#fff2cc', bold: true };
  doc.sheets[0].cells.C2 = { v: '=2+2' };
  merge(doc.sheets[0], [1, 1, 1, 2]);
  const buffer = await exportFile(doc, Excel, calculate(doc.sheets, Parser));
  const loaded = await loadFile(
    { name: 'test.xlsx', arrayBuffer: () => buffer, size: buffer.byteLength },
    Excel,
    true,
  );
  assert.equal(loaded.week, '2026-W53');
  assert.equal(loaded.sheets[0].cells.B2.v, '연습');
  assert.equal(loaded.sheets[0].cells.B2.fill.toLowerCase(), '#fff2cc');
  assert.equal(loaded.sheets[0].cells.C2.v, '=2+2');
  assert.deepEqual(loaded.sheets[0].merges.B2, [1, 2]);
});
test('기본 도구 범위 유지', () => {
  for (const id of ['undo', 'redo', 'join', 'fill', 'search', 'functions'])
    assert.ok(platformTools.includes(id));
  assert.ok(!platformTools.includes('filter'));
  assert.ok(!platformTools.includes('link'));
  assert.deepEqual(platformMenus.file, ['open', 'download', 'save', 'print']);
});

import { archiveWeek, delta, withDelta, weeklyOverrides, applyOverrides } from '../public/v2/archive.js';
import { buildCandidates, suggest } from '../public/v2/autocomplete.js';
import { bookingBlock, expandBookings, practiceSession } from '../public/v2/requests.js';

test('월별 수정과 삭제는 원본과 분리해 복원한다', () => {
  const base = blank('2026년 11월');
  base.cells.A1 = { v: '원본' };
  const next = structuredClone(base);
  delete next.cells.A1;
  next.cells.B2 = { v: '수정', note: '메모' };
  next.merges.B2 = [1, 2];
  next.widths[1] = 120;
  assert.deepEqual(withDelta(base, delta(base, next)), next);
  assert.equal(base.cells.A1.v, '원본');
});
test('자동완성은 한글 초성과 같은 열을 지원하며 취소선, 수식, 시간, 머리글은 제외', () => {
  const book = weeklyBook('2026-W45');
  Object.assign(book.sheets[0].cells, {
    B3: { v: '피아노 교실' },
    C3: { v: '피아노' },
    D3: { v: '피아노 취소', strike: true },
    F3: { v: '=SUM(A3)' },
  });
  book.sheets[1].cells.C4 = { v: '피아노' };
  const list = buildCandidates(book, 'B2');
  assert.equal(list.length, 2);
  assert.deepEqual(
    suggest('ㅍㅇㄴ', list).map((c) => c.value),
    ['피아노 교실', '피아노'],
  );
  assert.equal(suggest('교실', list)[0].value, '피아노 교실');
  assert.equal(suggest('=su', list)[0].value, '=SUM()');
  assert.deepEqual(suggest('09:', list), []);
});
test('월별 시트가 바뀌면 주간 직접 수정만 남기고 다른 셀을 새로 채운다', () => {
  const s = timetable('2026년 11월');
  s.cells.B3 = { v: '피아노' };
  const generate = () => archiveWeek('2026-W45', [{ i: 0, month: '2026-11' }], () => s, Parser);
  const base = generate();
  assert.equal(base.sheets[0].cells.B2.v, '피아노');
  const week = structuredClone(base);
  week.sheets[0].cells.C2 = { v: '직접 입력' };
  const edits = weeklyOverrides(base, week);
  s.cells.B3.v = '농구';
  s.cells.C3 = { v: '축구' };
  const updated = applyOverrides(generate(), edits);
  assert.equal(updated.sheets[0].cells.B2.v, '농구');
  assert.equal(updated.sheets[0].cells.C2.v, '직접 입력');
  s.cells.B3.strike = true;
  assert.equal(generate().sheets[0].cells.B2, undefined);
});
test('다음달 날짜를 앞 달에 미리 기입한 경우에도 실제 날짜의 주차에 자동 분류', () => {
  const s = timetable('2026년 12월');
  s.cells.B3 = { v: '1/8 진로교실 (홍길동)' };
  const next = archiveWeek('2027-W01', [{ i: 0, month: '2026-12' }], () => s, Parser);
  assert.equal(next.sheets[4].cells.B2.v, '진로교실\n(홍길동)');
});
test('원래 월별 셀 입력법으로 주차, 교실, 여러 시간과 강사를 신청 항목에 자동 입력', () => {
  const s = timetable('2026년 11월');
  s.cells.B3 = { v: '1·3주 10~12시 미술 (홍길동)' };
  const book = { monthId: '2026-11', index: 0, sheets: [s] },
    read = calculate([s], Parser),
    locations = new Map();
  preview(s, read, (x, y, pos) => locations.set(addr(x, y), pos));
  const block = bookingBlock(book, [1, 2, 1, 2], locations, read);
  const items = expandBookings(block, block.text);
  assert.equal(items.length, 4);
  assert.deepEqual(items[0], {
    date: '2026-11-02',
    hour: '10:00',
    room: '체육관',
    title: '미술',
    teacher: '홍길동',
  });
  assert.equal(items.at(-1).date, '2026-11-16');
  assert.equal(expandBookings(block, '미술').length, 5);
  assert.throws(() => expandBookings(block, '11/31 미술'));
  assert.throws(() => bookingBlock(book, [1, 2, 2, 2], locations, read));
});
test('주간 선택 셀을 날짜로 변환하고 중복 신청, 승인, 충돌 보호, 반려 처리', async () => {
  const book = weeklyBook('2026-W53');
  const block = bookingBlock(book, [1, 1, 1, 2], new Map(), calculate(book.sheets, Parser));
  const items = expandBookings(block, '노래 연습');
  assert.equal(items.length, 1);
  assert.equal(items[0].date, '2026-12-28');
  const demo = practiceSession('test');
  const one = (await demo.call('submit', { items })).requests[0];
  const two = (await demo.call('submit', { items })).requests[0];
  await assert.rejects(demo.call('approve', one));
  await demo.call('switch', { id: 'manager' });
  await demo.call('approve', one);
  await assert.rejects(demo.call('approve', two), /확정/);
  await demo.call('reject', two);
  assert.deepEqual(
    (await demo.call('state')).requests.map((r) => r.status),
    ['rejected', 'approved'],
  );
});
