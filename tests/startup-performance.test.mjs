import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const method = name => {
    const start = new RegExp(`\\n    (async )?${name}\\(`).exec(src).index + 1;
    const end = src.indexOf('\n    }\n', start) + 6;
    return eval('(' + src.slice(start, end).trim().replace(new RegExp(`^(async )?${name}\\(`), (_, a) => `${a || ''}function (`) + ')');
};
const gate = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const tick = () => new Promise(r => setImmediate(r));

test('시작 시 몰 이름은 수집 이력 RPC를 기다리지 않고 표시한다', async () => {
    const app = { _canOrderData: () => true, requestRender() {},
        _dsLoad: async (_key, _prop, fn) => ({ rows: await fn() }),
        supabase: { from: () => ({ select() { return this; }, order: async () => ({ data: [{ mall_key: 'shop', label: '공홈' }] }) }),
            rpc() { assert.fail('수집 상태는 핵심 조회 후에만 요청'); } },
        _loadCm29Sync() { assert.fail('동기화 이력은 후순위'); },
        _loadPullSync() { assert.fail('동기화 이력은 후순위'); },
    };
    await method('loadMalls').call(app, true);
    assert.equal(app._mallsLoaded, true);
    assert.equal(app.malls[0].label, '공홈');
});

test('보조 수집 이력 실패가 정상 몰 목록을 지우지 않는다', async () => {
    const malls = [{ mall_key: 'shop', label: '공홈' }];
    const app = { malls, currentUser: {}, _canOrderData: () => true, requestRender() {},
        supabase: { rpc: async () => { throw new Error('timeout'); } },
        _loadCm29Sync: async () => ({}), _loadPullSync: async () => ({}),
    };
    await method('_loadMallHealth').call(app);
    assert.equal(app.malls, malls);
    assert.equal(app._mallHealthLoading, false);
});

test('느린 매출은 메뉴 표시를 막지 않고 보조 조회는 핵심 조회 뒤에 실행한다', async () => {
    const orders = gate(), cs = gate(), calls = [];
    const app = { currentUser: {},
        loadCS() { calls.push('cs'); return cs.promise; },
        loadOrders() { calls.push('orders'); return orders.promise; },
        loadInitialData() { calls.push('initial'); return Promise.resolve(); },
        loadMalls() { calls.push('malls'); return Promise.resolve(); },
        requestRender() {}, _loadMallHealth() {}, loadChannelHealth() { calls.push('health'); },
        loadBacklogData() { calls.push('backlog'); }, _maybeMorning() { calls.push('morning'); },
    };
    await method('_loadStartupData').call(app);
    assert.deepEqual(calls, ['cs', 'orders', 'initial', 'malls']);
    assert.equal(app._startupCriticalPending, true);
    cs.resolve(); orders.resolve(); await tick();
    assert.equal(app._startupCriticalPending, false);
    assert.deepEqual(calls.slice(4), ['health', 'backlog', 'morning']);
});

test('로그아웃 후 도착한 시작 조회는 이전 사용자의 보조 조회를 실행하지 않는다', async () => {
    const pending = gate(); let background = 0;
    const app = { currentUser: {}, loadCS: () => pending.promise, loadOrders: async () => {},
        loadInitialData: async () => {}, loadMalls: async () => {}, requestRender() {},
        _loadMallHealth() { background++; }, loadChannelHealth() { background++; }, loadBacklogData() { background++; }, _maybeMorning() { background++; } };
    await method('_loadStartupData').call(app);
    app.currentUser = null; pending.resolve(); await tick();
    assert.equal(background, 0);
});

test('CS 동시 호출은 한 번만 읽고 완료 뒤에는 다시 갱신할 수 있다', async () => {
    const pending = gate(); let reads = 0;
    const app = { _canMenu: () => true, requestRender() {}, async _dsLoad() { reads++; await pending.promise; } };
    const load = method('loadCS');
    const first = load.call(app); await load.call(app);
    assert.equal(reads, 1);
    pending.resolve(); await first;
    assert.equal(app._csLoading, false);
    await load.call(app); assert.equal(reads, 2);
});

test('연속 렌더 요청이 다음 프레임을 뒤로 미루지 않는다', () => {
    const original = globalThis.requestAnimationFrame, frames = [];
    globalThis.requestAnimationFrame = fn => { frames.push(fn); return frames.length; };
    try {
        let rendered = 0;
        const app = { _renderTimeout: null, render() { rendered++; } };
        const request = method('requestRender');
        for (let i = 0; i < 100; i++) request.call(app);
        assert.equal(frames.length, 1);
        frames[0](); assert.equal(rendered, 1);
        request.call(app); assert.equal(frames.length, 2);
    } finally { globalThis.requestAnimationFrame = original; }
});
