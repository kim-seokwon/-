import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const start = src.indexOf('    async _loadSalesAgg() {');
const end = src.indexOf('\n    }\n', start) + 6;
const load = eval('(' + src.slice(start, end).trim().replace('async _loadSalesAgg()', 'async function()') + ')');
const batch = { monthly: [{ ym: '2026-12', amt: 100 }], daily: [], channel: [], stateTotals: [], brandChannel: [] };
const context = rpc => {
    const reads = [];
    return { reads, requestRender() {}, supabase: { rpc,
        from(table) { reads.push(table); return { select() { return this; }, async range() { return { data: table === 'sales_monthly' ? batch.monthly : [] }; } }; },
    } };
};
test('매출 묶음 성공 시 5개 뷰를 재조회하지 않고 동일한 데이터 형태를 제공한다', async () => {
    let calls = 0;
    const app = context(async name => { calls++; assert.equal(name, 'sales_bootstrap_v1'); return { data: batch }; });
    await load.call(app);
    assert.equal(calls, 1);
    assert.deepEqual(app.reads, ['dashboard_financial_daily']);
    assert.deepEqual(app.salesAggData.monthly, batch.monthly);
    assert.deepEqual(app.salesAggData.financialDaily, []);
});
test('RPC 미설치·잘못된 응답·예외는 기존 뷰 조회로 복구한다', async () => {
    for (const rpc of [async () => ({ error: { code: 'PGRST202' } }), async () => ({ data: {} }), async () => { throw new Error('offline'); }]) {
        const app = context(rpc); await load.call(app);
        assert.equal(app.reads.length, 6);
        assert.deepEqual(app.salesAggData.monthly, batch.monthly);
    }
});
test('권한상 빈 집계도 정상 응답으로 받아 불필요하게 재조회하지 않는다', async () => {
    const empty = Object.fromEntries(Object.keys(batch).map(k => [k, []]));
    const app = context(async () => ({ data: empty })); await load.call(app);
    assert.deepEqual(app.salesAggData.monthly, []);
    assert.equal(app.reads.length, 1);
});
test('집계 함수는 호출자 권한·기존 RLS 뷰를 사용하고 익명 실행을 허용하지 않는다', () => {
    const sql = fs.readFileSync(new URL('../supabase/migrations/20261217_sales_bootstrap.sql', import.meta.url), 'utf8');
    assert.match(sql, /security invoker/i);
    assert.doesNotMatch(sql, /security definer/i);
    assert.match(sql, /facts AS MATERIALIZED/);
    assert.match(sql, /FROM public\.order_facts/);
    assert.match(sql, /revoke all .* from public, anon/i);
    assert.match(sql, /grant execute .* to authenticated/i);
});
