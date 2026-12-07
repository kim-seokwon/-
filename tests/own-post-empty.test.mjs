import test from 'node:test'; import assert from 'node:assert/strict';
import { ownPostEmpty, lastCollected } from '../ownPostEmpty.js';
import { compEmptyHtml } from '../competitorBoard.js';
test('불러오는 중 ≠ 0건', () => assert.equal(ownPostEmpty({ tab: 'own', loaded: false }).kind, 'loading'));
test('읽기 실패는 0건이 아니라 실패 + 다시 불러오기', () => { const e = ownPostEmpty({ tab: 'review', loaded: true, err: true }); assert.equal(e.kind, 'failed'); assert.match(e.act.on, /loadSnsPosts/); assert.match(e.why, /리뷰·언급/); });
test('자사 계정 없음 → 연동 이동', () => { const e = ownPostEmpty({ tab: 'own', loaded: true, accounts: 0, total: 0 }); assert.equal(e.kind, 'none-linked'); assert.match(e.act.on, /integrations/); });
test('리뷰 탭은 계정 유무와 무관', () => assert.equal(ownPostEmpty({ tab: 'review', loaded: true, accounts: 0, total: 0 }).kind, 'never'));
test('전체 N건인데 조건 때문 → 조건 풀기 + 마지막 수집일', () => { const e = ownPostEmpty({ tab: 'own', loaded: true, accounts: 2, total: 40, filterLabel: '브랜드 로하이', lastDay: '2026-12-03' }); assert.equal(e.kind, 'filtered'); assert.match(e.why, /40건/); assert.match(e.why, /12\/3/); assert.match(e.act.on, /clearTblFilters/); });
test('저장 0건 → 원인 문구 + 다시 불러오기(조회 실패 아님 명시)', () => { const e = ownPostEmpty({ tab: 'own', loaded: true, accounts: 2, total: 0 }); assert.equal(e.kind, 'never'); assert.match(e.why, /조회 실패는 아닙니다/); assert.match(compEmptyHtml(e), /button/); });
test('lastCollected: KST 날짜 최댓값', () => assert.equal(lastCollected([{ created_at: '2026-12-02T20:00:00Z' }, { created_at: '2026-12-01T01:00:00Z' }, {}]), '2026-12-03'));
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const a = src.indexOf('    _snsPostRows(kind) {'), b = src.indexOf("    //  P0-01: 수집 실패 화면의 '다시 시도'", a);
const T = new Function(`return class T { ${src.slice(a, b)} }`)();
const mkApp = res => { const t = new T(); t.requestRender = () => {}; t.supabase = { from: () => { const q = { select: () => q, eq: (_c, k) => { q.k = k; return q; }, order: () => q, limit: () => q, then: r => r(res(q.k)) }; return q; } }; return t; };
test('loadSnsPosts: own·review 를 따로 받아 화면 쪽이 읽는다(전엔 loadNews 가 안 받아 늘 0건)', async () => {
    const t = mkApp(k => ({ data: k === 'own' ? [{ id: 1 }, { id: 2 }] : [{ id: 3 }], error: null }));
    await t.loadSnsPosts(); assert.equal(t._snsPostRows('own').length, 2); assert.equal(t._snsPostRows('review').length, 1); assert.equal(t._snsPosts.loaded, true); assert.equal(t._snsPosts.err, null);
});
test('loadSnsPosts: 읽기 실패는 err 로 남고(0건 아님) force 로 다시 받는다', async () => {
    let fail = true; const t = mkApp(k => fail ? { data: null, error: { message: 'boom' } } : { data: [{ id: k }], error: null });
    await t.loadSnsPosts(); assert.equal(t._snsPosts.err, 'boom'); assert.equal(ownPostEmpty({ tab: 'own', loaded: t._snsPosts.loaded, err: !!t._snsPosts.err }).kind, 'failed');
    fail = false; await t.loadSnsPosts(true); assert.equal(t._snsPosts.err, null); assert.equal(t._snsPostRows('own').length, 1);
});
test('화면 배선: 게시물 모드 진입 시 로드 · 두 목록이 _snsPostRows 사용 · 빈 칸에 원인 문구', () => {
    assert.match(src, /if \(this\.snsMode === 'posts'\) this\.loadSnsPosts\(\);/);
    assert.match(src, /const rawPosts = this\._snsPostRows\(tab\);/); assert.match(src, /const sidePostRows = this\._snsPostRows\(sidePostKind\);/);
    assert.match(src, /compEmptyHtml\(ownPostEmpty\(\{ tab,/);
});
