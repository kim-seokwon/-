// 12-03 사용성 리뷰 ③ — 배송대상을 출고 가능 / 예약 대기 / 출고 지연으로 나눈다(옵션 글자에서 예약 출고일 읽기)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shipPlan, itemShipFrom } from '../shipFlow.js';
const o = (date, opt, name = '상품') => ({ order_date: date, items: [{ product_name: name, option_name: opt }] });
const T = '2026-12-03';
test('일반배송 — 주문 2일째 출고 가능, 3일째부터 지연', () => {
    assert.equal(shipPlan(o('2026-12-01T03:00:00Z', '배송일=일반배송 (3-5일 소요), color=버터'), T).k, 'ready');
    assert.equal(shipPlan(o('2026-11-30T03:00:00Z', '배송=일반배송, size=M'), T).k, 'late');
});
test('2차 배송 12/21~ — 예약 대기, 날짜 표시', () => {
    const p = shipPlan(o('2026-11-29T03:00:00Z', '배송일=2차 배송 (12/21~ 순차발송), size=M'), T);
    assert.equal(p.k, 'wait'); assert.equal(p.from, '2026-12-21'); assert.match(p.label, /12\/21/);
});
test('예약일이 지났으면 출고 가능, 3일 넘으면 지연', () => {
    assert.equal(shipPlan(o('2026-11-20T03:00:00Z', '배송일=1차 배송 (12/02~ 순차발송)'), T).k, 'ready');
    assert.equal(shipPlan(o('2026-11-20T03:00:00Z', '배송일=1차 배송 (11/28~ 순차발송)'), T).k, 'late');
});
test('프리오더 3-4주 — 주문일+3주 전엔 예약 대기', () => {
    const p = shipPlan(o('2026-11-30T03:00:00Z', '배송일=프리오더 (3-4주 소요), size=2'), T);
    assert.equal(p.k, 'wait'); assert.equal(p.from, '2026-12-21');
});
test('프리오더 12/18 이내 발송 / 상품명 [only preorder]', () => {
    assert.equal(shipPlan(o('2026-11-27T03:00:00Z', '배송일=프리오더 (12/18 이내 발송), c', '[only preorder] CHRISTMAS PANTS'), T).from, '2026-12-18');
    assert.equal(shipPlan(o('2026-11-27T03:00:00Z', 'color=red', '[only preorder] PANTS'), T).k, 'wait');   // 날짜 미기재 예약
});
test('색·사이즈 숫자를 날짜로 착각하지 않는다', () => {
    assert.equal(itemShipFrom('color=1/2 그레이, size=3', '2026-12-01').resv, false);
    assert.equal(shipPlan(o('2026-12-02T03:00:00Z', 'size=10/11'), T).k, 'ready');
});
test('한 주문에 일반+예약이 섞이면 늦은 쪽(예약)을 따른다', () => {
    const x = { order_date: '2026-12-02T03:00:00Z', items: [{ option_name: '일반배송' }, { option_name: '2차 배송 (12/21~ 순차발송)' }] };
    assert.equal(shipPlan(x, T).k, 'wait');
});
test('12월 주문의 1/5~ 는 다음 해', () => {
    assert.equal(shipPlan(o('2026-12-20T03:00:00Z', '2차 배송 (1/5~ 순차발송)'), '2026-12-25').from, '2027-01-05');
});
test('한국 날짜 — 자정 넘긴 주문(UTC 15:30=KST 00:30)은 다음 날', () => {
    assert.equal(shipPlan(o('2026-11-30T15:30:00Z', '일반배송'), '2026-12-03').late, 2);   // KST 12-01 → 2일
});
test('검수 반려 1 — size=(1/2) 는 날짜가 아니다', () => {
    assert.equal(shipPlan(o('2026-12-01T03:00:00Z', '배송=일반배송, size=(1/2)'), T).k, 'ready');
    assert.equal(itemShipFrom('배송=일반배송, size=(1/2)', '2026-12-01').from, '');
});
test('검수 반려 2 — 날짜 모르는 예약 품목이 섞이면 예약 대기', () => {
    const x = { order_date: '2026-11-25T03:00:00Z', items: [{ option_name: '1차 배송 (12/01~ 순차발송)' }, { product_name: '[only preorder] PANTS', option_name: 'color=red' }] };
    assert.equal(shipPlan(x, T).k, 'wait');
});
