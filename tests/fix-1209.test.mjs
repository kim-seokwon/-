//  12-09 고장수정 4건 — main.js 의 실제 BhasApp 클래스를 만들어(생성자 없이) 돌린다.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAst } from 'rollup/parseAst';

const path = process.env.MAIN_JS || new URL('../main.js', import.meta.url);   // MAIN_JS = 고치기 전 파일로 되돌려 시험
const src = readFileSync(path, 'utf8');
const names = [], values = [];
let body = src;
for (const n of parseAst(src).body.filter(x => x.type === 'ImportDeclaration').reverse()) {
    const from = n.source.value;
    if (n.specifiers.length) {
        const mod = from.startsWith('.') ? await import(new URL('../' + from.slice(2), import.meta.url)) : null;
        for (const s of n.specifiers) {
            names.push(s.local.name);
            values.push(!mod ? () => ({}) : s.type === 'ImportNamespaceSpecifier' ? mod : mod[s.imported ? s.imported.name : 'default']);
        }
    }
    body = body.slice(0, n.start) + body.slice(n.end);
}
body = body.slice(0, body.lastIndexOf("window.addEventListener('DOMContentLoaded'")).replaceAll('import.meta.env.DEV', 'false');
const win = { addEventListener() {} };
const App = new Function(...names, 'window', 'document', `${body}\nreturn BhasApp;`)(
    ...values, win, { addEventListener() {}, querySelector: () => null, getElementById: () => null,
        createElement: () => ({ style: {}, classList: { add() {} }, appendChild() {}, setAttribute() {} }), body: { appendChild() {} }, head: { appendChild() {} } });
const mk = o => Object.assign(Object.create(App.prototype), o);

test('1. 독에 없는 화면을 최소화해도 아이콘이 그려진다', () => {
    const h = mk({})._dockFace(undefined);
    assert.match(h, /icons\/finder\.png/);
});
test('1. 화면 그리기 실패는 콘솔에 남는다', t => {
    const log = t.mock.method(console, 'error', () => {});
    const boom = new Error('boom');
    const a = mk({ appContainer: { set innerHTML(v) { if (v === '') throw boom; } }, currentView: 'home' });
    a.render();
    assert.ok(log.mock.calls.some(c => c.arguments.includes(boom)));
});

const base = o => mk({ currentUser: { id: 'u', name: '테스트', role: 'MASTER' }, _myId: () => 'u', _allNoteTodos: () => [],
    _canOrderData: () => true, _canMenu: () => true, remList: [], malls: [], ...o });

test('2. KST 오전 9시 전에도 알림의 오늘은 오늘', t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T23:30:00Z') });   // KST 12-10 08:30
    const n = base({ remList: [{ id: 1, due_date: '2026-12-10', title: 'a' }, { id: 2, due_date: '2026-12-09', title: 'b' }] })._notifs();
    assert.deepEqual(n.map(x => [x.id, x.kind]), [['rem:2', '기한 지남'], ['rem:1', '오늘까지']]);
});
test('2. KST 아침의 달력 오늘 버튼', t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-09T23:30:00Z') });
    const a = base({ render() {}, requestRender() {} }); a.calToday();
    assert.equal(a._calCursor, '2026-12-10');
});

const order = { id: 1, order_id: 'A1', mall_key: 'm', status: 'delivered', items: [] };
const orders = o => base({ orderFilter: 'target', orderMall: 'ALL', orderQuery: '', ds: { orders: { phase: 'ok' } },
    opage: { rows: [], counts: null, total: 0, page: 0, size: 50, loaded: true, loading: false, key: '' },
    _ordersState: () => ({ full: false, html: '' }), inventory: {}, _shipBundleIdx: { rows: [], at: Date.now() },
    _loadShipBundleIndex() {}, _loadShipAll() {}, _mallBrand: () => null, _mallLabel: () => '', _orderChannelLabel: () => '', ...o });
const text = a => a.renderOrders().replace(/<[^>]+>/g, ' ');
const NONE = /주문이 없습니다|(?<!\d)0건(?!이 아닙니다)/;

test('3. 탭을 바꿔 받는 중이면 0건이 아니라 불러오는 중', () => {
    const a = orders({}); Object.assign(a.opage, { rows: [order], total: 1, loading: true, rowsKey: '이전조건' });
    const h = text(a); assert.match(h, /불러오는 중/); assert.doesNotMatch(h, NONE);
});
test('3. 조회 실패는 실패로', () => {
    const a = orders({ ds: { orders: { phase: 'failed' } } }); a.opage.rowsKey = '이전조건';
    const h = text(a); assert.match(h, /불러오지 못했습니다/); assert.doesNotMatch(h, NONE);
});
test('3. 출고 구분 전체를 받는 중·실패', () => {
    const a = orders({ orderShipSub: 'ready', _shipAll: { loading: true, at: 0, rows: null } }); a.opage.rowsKey = a._opageKey();
    assert.match(text(a), /불러오는 중/); assert.doesNotMatch(text(a), /주문이 없습니다|출고 가능\s+0건/);
    a._shipAll = { loading: false, at: Date.now(), rows: null, err: true };
    assert.match(text(a), /불러오지 못했습니다/);
});
test('3. 다 받았는데 없으면 그대로 0건', () => {
    const a = orders({}); a.opage.rowsKey = a._opageKey();
    const h = text(a); assert.match(h, /0건/); assert.match(h, /주문이 없습니다/);
});

const comp = { lastRun: '2026-12-09T00:00:00Z', lastOk: '2026-11-17T00:00:00Z', allFail: true, reason: '(#10) does not have permission' };
test('4. 끊긴 주문 수집과 경쟁사 수집 실패가 알림에 뜬다', () => {
    const n = base({ compSyncHealth: comp, chanHealth: [
        { status: 'down', mall_key: 'k', channel: 'eland', brand: 'B', last_sync_at: '2026-11-23T00:00:00Z' },
        { status: 'down', mall_key: 'off', channel: 'cafe24' }, { status: 'late', mall_key: 'l' }],
        malls: [{ mall_key: 'off', alert_enabled: false }] })._notifs();
    assert.deepEqual(n.map(x => x.id).sort(), ['sync:ig:competitors:2026-11-17', 'sync:k:2026-11-23']);
});
test('4. 권한 없는 사람에게는 안 뜬다', () => {
    const n = base({ compSyncHealth: comp, chanHealth: [{ status: 'down', mall_key: 'k' }], _canOrderData: () => false, _canMenu: () => false })._notifs();
    assert.equal(n.length, 0);
});
test('4. SNS 화면을 안 열어도 경쟁사 수집 상태를 받는다', async () => {
    const q = { select: () => q, eq: () => q, or: () => q, order: () => q,
        limit: async () => ({ data: [{ run_at: '2026-12-09T00:00:00Z', result: 'error', detail: { tried: 3, ok: 0 } }] }) };
    const a = base({ supabase: { from: () => ({ ...q, select: s => s === '*' ? Promise.resolve({ data: [] }) : q }) }, requestRender() {} });
    await a.loadChannelHealth(); await new Promise(r => setImmediate(r));
    assert.equal(a.compSyncHealth?.allFail, true);
});

//  코덱스 반려 반례
test('3. 같은 조건 0건을 다시 받는 중이면 이전 조회 결과로 구분', () => {
    const a = orders({}); Object.assign(a.opage, { loading: true, rowsKey: a._opageKey() });
    const h = text(a); assert.match(h, /불러오는 중/); assert.match(h, /이전 조회 결과 0건/); assert.doesNotMatch(h, /주문이 없습니다/);
});
test('3. 같은 조건 재조회가 실패하면 실패 + 이전 조회 결과', () => {
    const a = orders({ ds: { orders: { phase: 'failed' } } }); a.opage.rowsKey = a._opageKey();
    const h = text(a); assert.match(h, /조회 실패/); assert.match(h, /이전 조회 결과 0건/); assert.doesNotMatch(h, /주문이 없습니다/);
});

const logDb = (reply, count) => ({ from: table => {
    const q = { select: () => q, eq: () => q, or: () => q, order: () => q, limit: async () => { count.log++; return reply(); },
        then: (res, rej) => Promise.resolve(table === 'channel_health' ? reply() : { data: [] }).then(res, rej) };
    return q;
} });
const flush = () => new Promise(r => setImmediate(r));
for (const [name, reply] of [['오류 반환', () => ({ error: { message: 'x' } })], ['예외', () => { throw new Error('net'); }]]) {
    test(`4. 상태 조회 ${name}이면 확인 불가로 보이고 다시 시도된다`, async () => {
        const count = { log: 0 };
        const a = base({ supabase: logDb(reply, count), requestRender() {}, showToast() {}, closeNotifCenter() {}, _readSet: () => new Set(), _saveRead() { throw new Error('재시도는 읽음 처리하지 않는다'); } });
        await a.loadChannelHealth(); await flush();
        const n = a._notifs();
        assert.deepEqual(n.map(x => x.title).sort(), ['경쟁사 인스타 수집 상태 확인 불가', '주문 수집 상태 확인 불가']);
        const before = count.log;
        a.supabase = logDb(() => ({ data: [] }), count);
        a.openNotif(n[0].id, n[0].view); await flush(); await flush();
        assert.ok(count.log > before);
        assert.equal(a._notifs().length, 0);
    });
}
test('4. 겹친 호출은 수집 로그를 한 번만 조회한다', async () => {
    const count = { log: 0 };
    const a = base({ supabase: logDb(() => ({ data: [] }), count), requestRender() {} });
    await Promise.all([a.loadChannelHealth(), a.loadChannelHealth()]); await flush();
    assert.equal(count.log, 2);   // 마지막 실행 1 + 마지막 성공 1
});
for (const menu of ['cs', 'inventory']) {
    test(`4. ${menu} 권한만 있으면 알림은 ${menu} 로 간다`, () => {
        const n = base({ chanHealth: [{ status: 'down', mall_key: 'k' }], _canMenu: id => id === menu })._notifs();
        assert.deepEqual(n.map(x => x.view), [menu]);
    });
}
