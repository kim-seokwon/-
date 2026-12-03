import test from 'node:test';
import assert from 'node:assert/strict';
import { compSyncHealth, compFreshness, compBand, compBandOrder } from '../competitorBoard.js';

const failLog = [{ run_at: '2026-12-03T05:00:58Z', result: 'error', detail: { ok: 0, tried: 50, failed: [{ handle: 'a', reason: '조회 실패: 10 (#10) Application does not have permission for this action' }, { handle: 'b', reason: '조회 실패: 10 (#10) Application does not have permission for this action' }] } }];
const okLog = [{ run_at: '2026-11-18T15:02:02Z' }];

test('11/19 이후 멈춤 — 멈춤·14일째·권한 원인', () => {
    const f = compFreshness(compSyncHealth(failLog, okLog), '2026-12-03');
    assert.equal(f.stale, true); assert.equal(f.lastDay, '2026-11-19'); assert.equal(f.days, 14);
    assert.match(f.cause, /권한/); assert.match(f.fix, /business_discovery/);
});
test('오늘 성공했으면 정상', () => {
    const f = compFreshness(compSyncHealth([{ run_at: '2026-12-03T01:00:00Z', result: 'ok', detail: {} }], [{ run_at: '2026-12-03T01:00:00Z' }]), '2026-12-03');
    assert.equal(f.stale, false);
});
test('어제 성공 + 지금 오류면 멈춤, 어제 성공 + 오류 없음이면 정상', () => {
    const okY = [{ run_at: '2026-12-02T03:00:00Z' }];
    assert.equal(compFreshness(compSyncHealth(failLog, okY), '2026-12-03').stale, true);
    assert.equal(compFreshness(compSyncHealth([{ run_at: '2026-12-02T03:00:00Z', result: 'ok', detail: {} }], okY), '2026-12-03').stale, false);
});
test('기록이 아예 없으면 멈춤으로 단정하지 않는다', () => {
    assert.equal(compFreshness(compSyncHealth([], []), '2026-12-03').stale, false);
});
test('날짜 묶음 — 이번 주 뭉뚱그림 없이 실제 구간', () => {
    assert.equal(compBand('2026-12-03', '2026-12-03', false), '오늘');
    assert.equal(compBand('2026-12-02', '2026-12-03', false), '어제');
    assert.equal(compBand('2026-11-29', '2026-12-03', false), '그 전 7일 안');
    assert.equal(compBand('2026-11-20', '2026-12-03', false), '7일보다 전');
    assert.equal(compBand('', '2026-12-03', false), '날짜 미확인');
    assert.equal(compBand('2026-11-19', '2026-11-19', true), '11/19(마지막 수집일)');
    for (const st of [true, false]) for (const k of ['2026-11-19', '2026-11-18', '2026-11-15', '2026-11-01', ''])
        assert.ok(compBandOrder(st, '2026-11-19').includes(compBand(k, '2026-11-19', st)));
});

test('검수: 오늘 성공 뒤 같은 날 전건 실패 → 띠는 뜨고 숫자는 오늘 기준', () => {
    const h = compSyncHealth([{ run_at: '2026-12-03T12:00:00Z', result: 'error', detail: { ok: 0, tried: 50, failed: [{ reason: '(#10) x' }] } }], [{ run_at: '2026-12-03T00:00:00Z' }]);
    const f = compFreshness(h, '2026-12-03');
    assert.equal(f.alert, true); assert.equal(f.stale, false); assert.equal(f.allFail, true);
});
test('검수: 부분 성공(49/50) 이면 오늘이 수집일 — 멈춤 아님', () => {
    const h = compSyncHealth([{ run_at: '2026-12-03T03:00:00Z', result: 'partial', detail: { ok: 49, tried: 50, failed: [{ reason: '(#10) x' }] } }], [{ run_at: '2026-11-18T15:00:00Z' }]);
    const f = compFreshness(h, '2026-12-03');
    assert.equal(f.stale, false); assert.equal(f.alert, false); assert.equal(f.lastDay, '2026-12-03');
});
test('검수: 멈춘 상태에서 기준일 뒤 글은 기준일로 묶지 않는다', () => {
    assert.equal(compBand('2026-12-02', '2026-11-19', true), '11/19 이후');
    assert.ok(compBandOrder(true, '2026-11-19').includes('11/19 이후'));
});
test('검수: 부분 성공 뒤 다음 실행 전건 실패 → 마지막 수집일은 부분 성공일 유지', () => {
    //  성공 조회(ok 또는 detail.ok>0)가 12/03 부분 성공 행을 돌려준다
    const h = compSyncHealth([{ run_at: '2026-12-03T04:00:00Z', result: 'error', detail: { ok: 0, tried: 50, failed: [{ reason: '(#10) x' }] } }],
        [{ run_at: '2026-12-03T03:00:00Z', result: 'partial', detail: { ok: 49 } }]);
    const f = compFreshness(h, '2026-12-03');
    assert.equal(f.lastDay, '2026-12-03'); assert.equal(f.stale, false); assert.equal(f.alert, true);
});
test('검수: 최신 수집 기록 조회 실패 → 성공 기록이 있어도 확인 불가(정상 단정 금지)', () => {
    const h = compSyncHealth([], [{ run_at: '2026-12-03T03:00:00Z', result: 'ok', detail: { ok: 49 } }], { logErr: true });
    const f = compFreshness(h, '2026-12-03');
    assert.equal(f.unknown, true); assert.equal(f.alert, true);
});
