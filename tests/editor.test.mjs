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
  doc.sheets[0].cells.D2 = { v: '예정', options: ['예정', '확정'], note: '예약 확인' };
  merge(doc.sheets[0], [1, 1, 1, 2]);
  const buffer = await exportFile(doc, Excel, calculate(doc.sheets, Parser));
  const loaded = await loadFile(
    { name: 'test.xlsx', arrayBuffer: () => buffer, size: buffer.byteLength },
    Excel,
    true,
  );
  assert.deepEqual(loaded.sheets[0].cells.D2.options, ['예정', '확정']);
  assert.equal(loaded.sheets[0].cells.D2.note, '예약 확인');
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
  assert.equal(next.sheets[4].cells.B2.v, '1/8 진로교실 (홍길동)');
  assert.equal(weekPreview(next, calculate(next.sheets, Parser))[0][3], '진로교실\n(홍길동)');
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

import {
  extendRange,
  fillEdge,
  fillInput,
  rangeStats,
  series,
  toggleReference,
  findMatches,
} from '../public/v2/ranges.js';
import { transpose } from '../public/v2/clipboard.js';
import { shortcutFor } from '../public/v2/sheet-commands.js';

test('숫자, 요일, 교시, 날짜, 시간 연속 채우기와 불규칙 입력의 반복', () => {
  for (const [input, n, expected] of [
    [['01', '03'], 3, '07'],
    [['금요일', '토요일'], 3, '월요일'],
    [['일', '월'], 2, '화'],
    [['2028-02-27', '2028-02-28'], 2, '2028-02-29'],
    [['23:00', '23:30'], 3, '00:30'],
    [['2교시', '3교시'], -1, '1교시'],
    [['교실01', '교실02'], 3, '교실04'],
  ])
    assert.equal(series(input)(n), expected);
  assert.equal(series(['2', '5', '6']), undefined);
  assert.equal(series(['수업 A', '수업 B']), undefined);
  const s = blank('수업');
  s.cells = { A3: { v: '5' }, A4: { v: '7' }, B3: { v: '=A3+$C$2' }, B4: { v: '=A4+$C$2' } };
  extendRange(s, [0, 2, 1, 3], [0, 0, 1, 1], true);
  assert.equal(s.cells.A1.v, '1');
  assert.equal(s.cells.B2.v, '=A2+$C$2');
  fillEdge(s, [1, 1, 3, 1], false);
  assert.equal(s.cells.D2.v, '=C2+$C$2');
  fillInput(s, [1, 1, 2, 3], '=A2+$A$1');
  assert.equal(s.cells.C4.v, '=B4+$A$1');
});
test('병합된 시간표 복사와 전치, 불완전한 범위에 쓰기 전 중단', () => {
  const s = blank('편집');
  merge(s, [2, 2, 2, 3]);
  const source = {
    x: 0,
    y: 0,
    width: 1,
    height: 2,
    cells: { A1: { v: '합주', bold: true } },
    merges: { A1: [1, 2] },
  };
  paste(s, [2, 2, 2, 3], '합주\n', source);
  assert.equal(s.cells.C3.v, '합주');
  assert.equal(s.cells.C4, undefined);
  const transposed = transpose(source);
  paste(s, [0, 0, 0, 0], '합주\t', transposed);
  assert.deepEqual(s.merges.A1, [2, 1]);
  const before = structuredClone(s);
  assert.throws(() => paste(s, [1, 2, 2, 2], '앞\t뒤'));
  assert.throws(() => extendRange(s, [2, 2, 2, 3], [2, 4, 2, 4], true));
  assert.deepEqual(s, before);
});
test('값·서식·수식 붙여넣기를 구분하고 메모 유지', () => {
  const source = { x: 0, y: 0, width: 1, height: 1, cells: { A1: { v: '=C1', bold: true } }, merges: {} };
  const s = blank('시간표');
  s.cells.B2 = { v: '수업', note: '예정', italic: true };
  const apply = (mode) => paste(s, [1, 1, 1, 1], '42', source, mode);
  apply('formats');
  assert.deepEqual(s.cells.B2, { v: '수업', note: '예정', bold: true });
  apply('formulas');
  assert.equal(s.cells.B2.v, '=D2');
  apply('values');
  assert.deepEqual(s.cells.B2, { v: '42', note: '예정', bold: true });
});
test('셀 주소 고정 순환, 단축키와 한글 자판의 영문 키 위치', () => {
  for (const [v, expected] of [
    ['A1', '$A$1'],
    ['$A$1', 'A$1'],
    ['A$1', '$A1'],
    ['$A1', 'A1'],
  ])
    assert.equal(toggleReference('=' + v, v.length + 1).value, expected);
  assert.equal(toggleReference('="A1"', 3), undefined);
  assert.equal(shortcutFor({ key: 'ㅇ', code: 'KeyD', ctrlKey: true }), 'fillDown');
  assert.equal(shortcutFor({ key: 'm', code: 'KeyM', metaKey: true, altKey: true }), 'cellComment');
  assert.equal(shortcutFor({ key: 'F2', shiftKey: true }), 'note');
});
test('수식 본문, 계산값과 범위로 찾기 및 선택 통계', () => {
  const s = blank('수업');
  s.cells = { A1: { v: '10' }, A2: { v: '=A1+5' }, B1: { v: '주말 수업' }, B2: { v: '수업' } };
  const read = calculate([s], Parser);
  assert.equal(findMatches(s, read, { term: '15' })[0].k, 'A2');
  assert.equal(findMatches(s, read, { term: 'a1', formulas: true })[0].k, 'A2');
  assert.deepEqual(
    findMatches(s, read, { term: '수업', rect: [1, 0, 1, 0] }).map((t) => t.k),
    ['B1'],
  );
  assert.deepEqual(
    findMatches(s, read, { term: '수업', exact: true }).map((t) => t.k),
    ['B2'],
  );
  assert.deepEqual(rangeStats(s, [0, 0, 1, 1], read), {
    합계: 25,
    평균: 12.5,
    최소: 10,
    최대: 15,
    개수: 4,
    '숫자 개수': 2,
  });
});
test('연습용 직원 댓글과 답글을 예약과 분리하고 해결 상태와 주소 유지', async () => {
  const store = new Map();
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { setItem: (k, v) => store.set(k, v), getItem: (k) => store.get(k) },
  });
  try {
    const demo = practiceSession('threads');
    const p = { sheet: 'week:2026-W50:2', address: 'B2' };
    await demo.call('comment', { ...p, message: '연습' });
    await demo.call('switch', { id: 'manager' });
    const r = await demo.call('comment', { ...p, message: '답글' });
    assert.deepEqual(
      r.threads[0].messages.map((m) => m.uid),
      ['applicant', 'manager'],
    );
    assert.equal((await demo.call('resolve', p)).threads[0].resolved, true);
    assert.equal((await practiceSession('threads').call('reopen', p)).threads[0].resolved, false);
    assert.equal((await demo.call('state')).requests.length, 0);
    assert.equal((await demo.call('discussions', { sheet: 'week:2026-W50:3' })).threads.length, 0);
  } finally {
    if (old) Object.defineProperty(globalThis, 'localStorage', old);
    else delete globalThis.localStorage;
  }
});

test('다른 달을 참조하는 수식은 필요한 탭을 한 번만 읽고 다음 계산에 변경 반영', () => {
  const page = blank('2027년 1월'),
    previous = blank('2026년 12월');
  page.cells.A1 = { v: "=SUM('2026년 12월'!A1:A2)" };
  page.cells.B1 = { v: "='2026년 12월'!A2" };
  previous.cells.A1 = { v: '3' };
  previous.cells.A2 = { v: '5' };
  let loads = 0;
  const resolve = (name) => {
    loads++;
    assert.equal(name, previous.name);
    return previous;
  };
  const read = calculate([page], Parser, resolve);
  assert.equal(loads, 0);
  assert.equal(read(page, 0, 0), 8);
  assert.equal(read(page, 1, 0), 5);
  assert.equal(loads, 1);
  previous.cells.A1.v = '7';
  assert.equal(calculate([page], Parser, resolve)(page, 0, 0), 12);
});

import { inspectWorkbook, fromBase64, toBase64 } from '../public/v2/workbook-source.js';
import { visibleInk } from '../public/v2/cell-text.js';

test('원본에서 배경과 같은 글자색만 화면에서 구분해 표시한다', () => {
  assert.equal(visibleInk('#FFFFFF'), '#111827');
  assert.equal(visibleInk('#000000', '#000000'), '#ffffff');
  assert.equal(visibleInk('#129977', '#111827'), '#129977');
  assert.equal(visibleInk(undefined, '#ffffff'), '');
});

test('원본 전체 점검은 숨김 시트와 메모 전용 셀을 포함하고 오류가 난 탭을 알린다', async () => {
  const one = blank('수업'),
    two = blank('보조');
  one.cells.B3 = { v: '창작 수업', note: '교구' };
  one.cells.C3 = { v: '=SUM(A1:A2)' };
  one.merges.B3 = [1, 2];
  two.cells.B7 = { note: '메모만 작성' };
  const source = {
    tabs: [
      { i: 0, name: one.name },
      { i: 1, name: two.name, hidden: true },
    ],
    readTab: (i) => [one, two][i],
  };
  assert.deepEqual(await inspectWorkbook(source), { cells: 2, merges: 1, formulas: 1, notes: 2 });
  assert.equal(await inspectWorkbook(source, (tab) => !tab.hidden), undefined);
  source.readTab = (i) => {
    if (i) throw Error('invalid');
    return one;
  };
  await assert.rejects(inspectWorkbook(source), /보조 시트 확인 실패/);
  const bytes = Uint8Array.from({ length: 50001 }, (_, i) => i % 256);
  assert.deepEqual(fromBase64(toBase64(bytes)), bytes);
});

test('한 시간에 정규·날짜 지정 일정이 겹치면 원문 셀, 담당자, 메모와 개별 신청을 유지한다', () => {
  const s = timetable('2026년 11월');
  s.cells.B3 = { v: '농구 (홍길동)', note: '공 준비' };
  s.cells.B4 = { v: '11/2 미술 (김선생)\n\n요가 (이선생)', fill: '#fff2cc' };
  const origins = new Map();
  const week = archiveWeek(
    '2026-W45',
    [{ i: 0, month: '2026-11' }],
    () => s,
    Parser,
    undefined,
    (i, key, entries) => origins.set(i + ':' + key, entries),
  );
  const c = week.sheets[0].cells.B2;
  assert.equal(c.fill, '#fff2cc');
  assert.equal(c.v, s.cells.B3.v + '\n\n' + s.cells.B4.v);
  assert.ok(c.note.includes('공 준비'));
  assert.deepEqual(
    origins.get('0:B2').map((e) => e.address),
    ['B3', 'B4'],
  );
  assert.equal(origins.get('0:B2')[1].text, s.cells.B4.v);
  const block = bookingBlock(week, [1, 1, 1, 2], null, calculate(week.sheets, Parser));
  const events = expandBookings(block, block.text);
  assert.deepEqual(
    events.map((e) => [e.title, e.teacher]),
    [
      ['농구', '홍길동'],
      ['미술', '김선생'],
      ['요가', '이선생'],
    ],
  );
  const p = preview(s, calculate([s], Parser));
  assert.equal(p.commonSchedules.length, 2);
  assert.equal(p.datedReservations.length, 1);
});

test('하나의 병합 활동은 주간 각 시간에서 같은 월별 원문으로 연결된다', () => {
  const s = timetable('2026년 11월');
  s.cells.B3 = { v: '기타 연습' };
  s.merges.B3 = [1, 4];
  const refs = [];
  archiveWeek(
    '2026-W45',
    [{ i: 0, month: '2026-11' }],
    () => s,
    Parser,
    undefined,
    (i, k, sources) => refs.push([i, k, sources.map((c) => c.address)]),
  );
  assert.deepEqual(refs, [
    [0, 'B2', ['B3']],
    [0, 'B4', ['B3']],
  ]);
});

test('주간 셀에 월별 전체 문구를 복원해도 다른 날짜와 시간까지 신청하지 않는다', () => {
  const s = timetable('2026년 11월');
  const text = ' 11/2 9~11시\n 농구 (홍길동)\n\n11/9 10~12시 공예 (김선생) ';
  s.cells.B3 = { v: text, note: '준비물\n확인하기' };
  s.merges.B3 = [1, 4];
  const build = (id) => archiveWeek(id, [{ i: 0, month: '2026-11' }], () => s, Parser);
  const first = build('2026-W45'),
    second = build('2026-W46');
  assert.equal(first.sheets[0].cells.B2.v, text);
  assert.equal(first.sheets[0].cells.B4.v, text);
  assert.ok(first.sheets[0].cells.B2.note.includes(s.cells.B3.note));
  assert.equal(second.sheets[0].cells.B2, undefined);
  assert.equal(second.sheets[0].cells.B4.v, text);
  const items = (book) => {
    const block = bookingBlock(book, [1, 3, 1, 4], null, calculate(book.sheets, Parser));
    return expandBookings(block, block.text);
  };
  assert.deepEqual(items(first), [
    { date: '2026-11-02', hour: '10:00', room: '체육관', title: '농구', teacher: '홍길동' },
  ]);
  assert.deepEqual(items(second), [
    { date: '2026-11-09', hour: '10:00', room: '체육관', title: '공예', teacher: '김선생' },
  ]);
  const copy = structuredClone(first);
  copy.sheets[0].cells.B4.v = '합주';
  const changes = weeklyOverrides(first, copy);
  assert.deepEqual(Object.keys(changes[0]), ['cells']);
  const restored = applyOverrides(build('2026-W45'), changes);
  assert.equal(items(restored)[0].title, '합주');
  assert.equal(restored.sheets[0].cells.B2.v, text);
});

test('병합 셀과 별개인 같은 내용의 두 주소는 주간표와 복사본에도 두 번 남는다', () => {
  const s = timetable('2026년 11월');
  const v = '매주 월\n10명 체육교실\n(홍길동)';
  s.cells.B3 = { v };
  s.cells.B4 = { v };
  const w = archiveWeek('2026-W45', [{ i: 0, month: '2026-11' }], () => s, Parser);
  const copied = parseTSV(asTSV(w.sheets[0], [1, 1, 1, 1]));
  assert.equal(copied[0][0], v + '\n\n' + v);
});

test('메모만 있는 병합 칸은 주간표에 메모를 남기고 예약을 만들지 않는다', () => {
  const s = timetable('2026년 11월');
  s.cells.B3 = { note: '문 잠금 확인' };
  s.merges.B3 = [1, 4];
  const refs = [];
  const w = archiveWeek(
    '2026-W45',
    [{ i: 0, month: '2026-11' }],
    () => s,
    Parser,
    undefined,
    (day, k, list) => refs.push([day, k, list.map((o) => o.address)]),
  );
  assert.deepEqual(refs, [
    [0, 'B2', ['B3']],
    [0, 'B4', ['B3']],
  ]);
  assert.ok(w.sheets[0].cells.B4.note.includes('문 잠금 확인'));
  assert.deepEqual(weekPreview(w, calculate(w.sheets, Parser)), []);
});

test('월별 수식은 주간표에서 원래 주소의 계산값을 쓰고 수식 원문도 유지한다', () => {
  const s = timetable('2026년 11월');
  s.cells.B3 = { v: '=Z1' };
  s.cells.Z1 = { v: '매주 월  체험\n(홍길동)' };
  const refs = [];
  const w = archiveWeek(
    '2026-W45',
    [{ i: 0, month: '2026-11' }],
    () => s,
    Parser,
    undefined,
    (_, k, list) => refs.push(list[0].text),
  );
  assert.equal(w.sheets[0].cells.B2.v, s.cells.Z1.v);
  assert.deepEqual(refs, ['=Z1']);
});
