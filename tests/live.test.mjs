import test from 'node:test';
import assert from 'node:assert/strict';
import { pageId, SharedDraft, rebasePage, same } from '../public/v2/live-model.js';

const id = 'week-2027-W01-1';
const page = (values) => ({
  cells: Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v === null ? null : { v }])),
});
function fromServer(draft, version, value, sent) {
  return draft.receive({ rev: version, pages: { [id]: value }, accepted: !!sent }, sent || {});
}

test('주간 요일, 월별, 원본 탭을 구분한다', () => {
  assert.equal(pageId({ week: '2027-W01', index: 1 }), id);
  assert.equal(pageId({ tab: 0, monthId: '2027-01' }), 'tab-0');
  assert.equal(pageId({ monthId: '2027-01' }), 'month-2027-01');
  assert.equal(pageId({}), null);
  assert.ok(same({ v: '12', bold: true }, { bold: true, v: '12' }));
});

test('같은 버전에서 다른 셀을 편집하면 순서와 무관하게 합친다', () => {
  const draft = new SharedDraft();
  draft.stage(id, page({ B2: '노래' }));
  const sent = draft.writes();
  fromServer(draft, 1, page({ C3: '합주' }));
  assert.deepEqual(draft.read(id), page({ C3: '합주', B2: '노래' }));
  assert.deepEqual(draft.conflicts, {});
  assert.deepEqual(sent[id], page({ B2: '노래' }));
  const merged = draft.writes();
  fromServer(draft, 2, merged[id], merged);
  assert.equal(draft.dirty, false);
});
test('응답 전에 새로 입력한 문자열과 다시 지운 칸 모두 저장 대기', () => {
  for (const next of [page({ B2: '다음' }), {}]) {
    const draft = new SharedDraft();
    draft.stage(id, page({ B2: '첫째' }));
    const sent = draft.writes();
    draft.stage(id, next);
    fromServer(draft, 1, sent[id], sent);
    assert.deepEqual(draft.writes()[id], next);
  }
});
test('통신 중단 후 같은 셀 충돌만 사용자에게 확인하고 다른 셀은 유지', () => {
  for (const mine of [true, false]) {
    const d = new SharedDraft();
    fromServer(d, 2, page({ B2: '기존' }));
    d.stage(id, page({ B2: '내 수정', C3: '내 일정' }));
    const restored = Object.assign(new SharedDraft(), JSON.parse(JSON.stringify(d.recovery())));
    fromServer(restored, 4, page({ B2: '상대 수정', D4: '상대 일정' }));
    assert.deepEqual(
      restored.conflicts[id].map((c) => c.k),
      ['B2'],
    );
    assert.deepEqual(restored.writes(), {});
    fromServer(restored, 5, page({ B2: '상대 수정', D4: '다른 일정' }));
    assert.equal(restored.conflicts[id].length, 1);
    restored.resolve(id, mine);
    assert.deepEqual(
      restored.writes()[id],
      page({ B2: mine ? '내 수정' : '상대 수정', C3: '내 일정', D4: '다른 일정' }),
    );
  }
});
test('삭제와 재입력 충돌, 동일한 수정의 재시도, 열 너비와 서식 병합', () => {
  const base = page({ B2: '원래' });
  const deleted = page({ B2: null });
  assert.equal(rebasePage(base, deleted, page({ B2: '수정' })).conflicts.length, 1);
  assert.equal(rebasePage(base, deleted, deleted).conflicts.length, 0);
  assert.deepEqual(rebasePage({}, { widths: { 1: 120 } }, { cells: { B2: { bold: true } } }).result, {
    widths: { 1: 120 },
    cells: { B2: { bold: true } },
  });
});
test('병합 범위에 겹친 다른 직원의 입력을 숨기지 않는다', () => {
  const mine = { ...page({ B2: '행사' }), merges: { B2: [1, 2] } };
  const other = page({ B3: '수업' });
  for (const [local, remote] of [
    [mine, other],
    [other, mine],
  ]) {
    const d = new SharedDraft();
    d.stage(id, local);
    fromServer(d, 1, remote);
    assert.ok(d.conflicts[id].length);
    assert.deepEqual(d.read(id), local);
    d.resolve(id, false);
    assert.deepEqual(d.read(id), remote);
    assert.equal(d.dirty, false);
  }
});
