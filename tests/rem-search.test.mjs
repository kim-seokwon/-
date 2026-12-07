import test from 'node:test'; import assert from 'node:assert/strict';
import { remMatch, remFilter } from '../remSearch.js';
const items = [
    { title: '택배 박스 주문', list: '기본', memo: '' },
    { title: '원단 입고 확인', list: '생산', from: '대성원단', tags: ['급함'] },
    { title: '세금계산서 발행', list: '기본', memo: '12월 말까지' },
];
test('빈 검색어는 전부', () => { assert.equal(remFilter(items, '').length, 3); assert.equal(remFilter(items, '  ').length, 3); });
test('제목 일부 일치', () => { assert.deepEqual(remFilter(items, '원단').map(x => x.title), ['원단 입고 확인']); });
test('메모·출처·꼬리표도 찾는다', () => { assert.equal(remFilter(items, '12월').length, 1); assert.equal(remFilter(items, '대성').length, 1); assert.equal(remFilter(items, '#급함').length, 1); });
test('낱말 여러 개는 모두 들어야', () => { assert.equal(remFilter(items, '기본 발행').length, 1); assert.equal(remFilter(items, '기본 원단').length, 0); });
test('없는 말은 0건', () => { assert.equal(remFilter(items, '없는말').length, 0); });
test('NFD 한글도 NFC 와 같다', () => { assert.equal(remMatch(items[0], '택배'.normalize('NFD')), true); });
