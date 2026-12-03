//  12-03 ⑧ CS '처리중'이 무엇을 기다리나 — waitingAt
import test from 'node:test'; import assert from 'node:assert/strict';
import { waitingAt, WAIT } from '../csStages.js';
const t = o => ({ status: '처리중', pickup_stage: '완료', inspect_stage: '완료', reship_stage: null, refund_stage: null, ...o });
test('단계 순서대로 첫 대기를 고른다', () => {
    assert.equal(waitingAt(t({ pickup_stage: '대기' })), '수거 대기');
    assert.equal(waitingAt(t({ inspect_stage: '대기' })), '검품 대기');
    assert.equal(waitingAt(t({ reship_stage: '대기' })), '교환출고 대기');
    assert.equal(waitingAt(t({ refund_stage: '대기' })), '환불 대기');
    assert.equal(waitingAt(t({})), '완료 처리 대기');
});
test('완료·옛 단계 없는 건은 null, 옛 수거접수는 수거 대기', () => {
    assert.equal(waitingAt(t({ status: '완료', refund_stage: '대기' })), null);
    assert.equal(waitingAt({ status: '처리중' }), null);
    assert.equal(waitingAt({ status: '수거접수' }), '수거 대기');
    assert.deepEqual(WAIT, ['수거 대기', '검품 대기', '교환출고 대기', '환불 대기', '완료 처리 대기']);
});
