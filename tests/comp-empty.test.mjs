import test from 'node:test'; import assert from 'node:assert/strict';
import { compEmpty, compEmptyHtml } from '../competitorBoard.js';
test('계정 0 → 핸들 추가', () => { const e = compEmpty({ accounts: 0 }); assert.equal(e.kind, 'none-linked'); assert.match(e.act.on, /addCompetitor/); });
test('수집 멈춤이 조건보다 먼저', () => { const e = compEmpty({ accounts: 5, filtered: true, fresh: { stale: true, lastDay: '2026-11-19' } }); assert.equal(e.kind, 'stale'); assert.match(e.why, /11\/19/); });
test('조건 때문 → 조건 풀기', () => { const e = compEmpty({ accounts: 5, filtered: true, filterLabel: '오늘 게시', fresh: { lastDay: '2026-12-03' } }); assert.equal(e.kind, 'filtered'); assert.match(e.why, /오늘 게시/); });
test('정상인데 없음 → 버튼 없음', () => { const e = compEmpty({ accounts: 5, fresh: { lastDay: '2026-12-03' } }); assert.equal(e.kind, 'empty'); assert.equal(e.act, null); assert.doesNotMatch(compEmptyHtml(e), /button/); });
test('검수: 성공 수집 기록 없음 → 정상 단정 금지, 다시 확인', () => {
    const e = compEmpty({ accounts: 1, fresh: { stale: false, lastDay: null } }); assert.equal(e.kind, 'unknown'); assert.match(e.act.on, /retryNews/);
    const f = compEmpty({ accounts: 1, filtered: true, checkFresh: true, fresh: {} }); assert.equal(f.kind, 'unknown');
});
test('수집과 무관한 목록(전체·게시물 없음 분류)은 수집 상태로 판정하지 않음', () => {
    const e = compEmpty({ accounts: 3, filtered: true, filterLabel: '게시물 없음', checkFresh: false, fresh: {} }); assert.equal(e.kind, 'filtered');
});
test('성공 기록 확인 + 없음 → 정상인데 없음', () => { assert.equal(compEmpty({ accounts: 1, fresh: { lastDay: '2026-12-03' } }).kind, 'empty'); });
test('검수: 수집 상태 확인 불가(unknown) → 정상인데 없음 금지', () => { assert.equal(compEmpty({ accounts: 1, fresh: { unknown: true, lastDay: '' } }).kind, 'unknown'); });
