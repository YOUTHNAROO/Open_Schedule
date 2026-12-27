import test from 'node:test';
import assert from 'node:assert/strict';
import { layouts, layoutFor, layoutFields } from '../public/js/staff-layout.js';

test('직원은 예약표형 또는 시트형 중 하나를 저장하고 다시 열 수 있다', () => {
  assert.deepEqual(layouts.map(([id]) => id), ['classic', 'sheet']);
  for (const [id] of layouts) {
    const fields = layoutFields('staff', id);
    assert.deepEqual(fields, { staffLayout: id });
    assert.equal(layoutFor('staff', fields.staffLayout), id);
  }
});

test('기존 직원과 지원하지 않는 테마는 예약표형으로 시작한다', () => {
  for (const value of [undefined, null, 'split', 'other', ['classic', 'sheet']]) {
    assert.equal(layoutFor('staff', value), 'classic');
    assert.deepEqual(layoutFields('staff', value), { staffLayout: 'classic' });
  }
});

test('직원이 아니면 시트형 설정을 저장하거나 불러오지 않는다', () => {
  for (const type of ['youth', undefined, '']) {
    assert.deepEqual(layoutFields(type, 'sheet'), {});
    assert.equal(layoutFor(type, 'sheet'), 'classic');
  }
});
