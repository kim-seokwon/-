//  주문 날짜필터 통합시험 — main.js 의 실제 메서드(_orderRange·_opageKey·loadOrderPage·_ordersRangeChanged)를
//  원문에서 잘라 가짜 DB 위에서 돌린다. 배송대상 257건 → 다음 쪽 → 날짜 적용/해제 흐름.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { orderRangeOf, orderRangeBounds } from '../orderRange.js';
const src = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const cut = (from, to) => { const a = src.indexOf(from); const b = src.indexOf(to, a); assert.ok(a > 0 && b > a, from); return src.slice(a, b); };
const body = cut('    _opageInit() {', '    //  주문일 기간 거르기') + cut('    _orderRange() {', '    //  ② 반려1 — 합배송 판정용') + cut('    _ordersRangeChanged(view, before) {', '    clearTblFilters(view) {');
const T = new Function('orderRangeOf', 'orderRangeBounds', 'dsBegin', 'dsSucceed', 'dsFail', 'claimCount',
    `return class T { ${body} }`)(orderRangeOf, orderRangeBounds, s => s, s => s, (s) => s, () => 0);

//  한국 날짜 d(YYYY-MM-DD) 정오에 주문 n건
const mk = (day, n, op = 'pre') => Array.from({ length: n }, (_, i) => ({ id: `${day}-${i}`, op_status: op, order_date: `${day}T12:00:00+09:00` }));
const DB = [...mk('2026-12-06', 10), ...mk('2026-12-03', 7), ...mk('2026-11-20', 240), ...mk('2026-12-06', 3, 'done')];
function q() {
    const f = []; let range = [0, 1e9]; let head = false;
    const b = {
        select(_c, o) { head = !!(o && o.head); return b; },
        eq(k, v) { f.push(r => r[k] === v); return b; }, in(k, v) { f.push(r => v.includes(r[k])); return b; },
        not() { return b; }, or() { return b; },
        gte(k, v) { f.push(r => Date.parse(r[k]) >= Date.parse(v)); return b; },
        lte(k, v) { f.push(r => Date.parse(r[k]) <= Date.parse(v)); return b; },
        order() { return b; }, range(a, z) { range = [a, z]; return b; },
        then(res) { const rows = DB.filter(r => f.every(g => g(r))); res({ data: head ? null : rows.slice(range[0], range[1] + 1), count: rows.length, error: null }); },
    };
    return b;
}
function app() {
    const a = new T();
    a.supabase = { from: () => q(), rpc: async () => ({ data: [] }) };
    a.ds = {}; a._ds = () => ({}); a.requestRender = () => {};
    a._itemsFor = async () => []; a._loadShipUnknown = async () => []; a._loadShipBundleIndex = () => {};
    a.tblFilt = {}; a.orderFilter = 'target'; a.orderMall = 'ALL'; a.orderQuery = '';
    return a;
}
const settle = async a => { for (let i = 0; i < 50 && a.opage.loading; i++) await new Promise(r => setTimeout(r, 1)); };
const nextDisabled = pg => (pg.page + 1) * pg.size >= pg.total;
const setRange = async (a, r) => { const before = (a._orderRange() || []).join('~'); a.tblFilt.orders = r ? { order_date: ['@range', ...r] } : {}; return a._ordersRangeChanged('orders', before); };

test('배송대상 257 → 다음 쪽 → 날짜 적용에서 첫 쪽 재조회·total·다음 비활성 → 해제 복귀', async () => {
    const a = app(); await a.loadOrderPage(true);
    assert.equal(a.opage.total, 257); assert.equal(a.opage.rows.length, 50); assert.equal(nextDisabled(a.opage), false);
    a.opage.page = 1; await a.loadOrderPage(true); assert.equal(a.opage.rows.length, 50);   // 다음 쪽(50→)
    //  최근 7일(12/1~7): 다음 쪽(page 1)에서 걸어도 첫 쪽부터 다시 — 이전엔 17건이 한 쪽(50)에 갇혀 다음이 0건
    assert.equal(await setRange(a, ['2026-12-01', '2026-12-07', '최근 7일']), true); await settle(a);
    assert.equal(a.opage.page, 0); assert.equal(a.opage.total, 17); assert.equal(a.opage.rows.length, 17); assert.equal(nextDisabled(a.opage), true);
    //  12/6 하루
    await setRange(a, ['2026-12-06', '2026-12-06', '12/6']); await settle(a);
    assert.equal(a.opage.page, 0); assert.equal(a.opage.total, 10); assert.equal(a.opage.rows.length, 10); assert.equal(nextDisabled(a.opage), true);
    assert.ok(a.opage.rows.every(r => r.order_date.startsWith('2026-12-06') && r.op_status === 'pre'));   // 배송대상 필터는 유지
    //  해제 → 257·첫 쪽·다음 활성
    await setRange(a, null); await settle(a);
    assert.equal(a.opage.page, 0); assert.equal(a.opage.total, 257); assert.equal(a.opage.rows.length, 50); assert.equal(nextDisabled(a.opage), false);
});
test('같은 기간을 다시 골라도 쪽을 건드리지 않는다(변화 없음 → false)', async () => {
    const a = app(); await a.loadOrderPage(true); a.opage.page = 2;
    assert.equal(await setRange(a, null), false); assert.equal(a.opage.page, 2);
});
test('쪽 키에 기간이 들어간다(기간만 바뀌어도 캐시 재사용 금지)', () => {
    const a = app(); a.opage = { page: 0 }; const k0 = a._opageKey(); a.tblFilt.orders = { order_date: ['@range', '2026-12-06', '2026-12-06', 'x'] };
    assert.notEqual(a._opageKey(), k0);
});
test('받는 중에 기간이 또 바뀌어도 마지막 기간으로 끝난다(낡은 쪽 안 남음)', async () => {
    const a = app(); await a.loadOrderPage(true);
    await setRange(a, ['2026-12-01', '2026-12-07', '최근 7일']);          // 로딩 시작(안 기다림)
    await setRange(a, ['2026-12-06', '2026-12-06', '12/6']);              // 로딩 중 재변경
    await settle(a); await settle(a);
    assert.equal(a.opage.total, 10); assert.equal(a.opage.key.split('|').pop(), '2026-12-06~2026-12-06');
});
