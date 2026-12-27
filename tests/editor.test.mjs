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
