import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');

test('수집 상태 지연 로드: 회차·사용자·조직 검사로 옛 응답이 새 상태를 덮지 못한다', () => {
    assert.match(main, /_deferSyncHealth\(malls\)[\s\S]*?const live = \(\) => gen === this\._syncHealthGen && scope === this\._syncScope\(\) && !!this\.currentUser/);
    assert.match(main, /if \(!live\(\)\) return;\s+this\.cm29Sync = c; this\.pullSync = p;/);
    assert.match(main, /loadCompHealth\(gen = this\._compHealthGen, scope = this\._syncScope\(\)\)/);
    assert.match(main, /if \(live\(\)\) this\.compSyncHealth = compSyncHealth\(last\.data/);
});

test('로그아웃·강제 로그인·몰 권한 없음 경로는 타이머 취소+회차 증가+상태 비움', () => {
    const fn = main.match(/_cancelSyncHealth\(\) \{[\s\S]*?\n    \}/)[0];
    assert.match(fn, /clearTimeout\(this\._syncHealthTimer\); clearTimeout\(this\._compHealthTimer\)/);
    assert.match(fn, /_syncHealthGen = \(this\._syncHealthGen \|\| 0\) \+ 1/);
    assert.match(fn, /_compHealthGen = \(this\._compHealthGen \|\| 0\) \+ 1/);
    assert.match(fn, /this\.cm29Sync = undefined; this\.pullSync = undefined; this\.compSyncHealth = undefined/);
    assert.match(main, /forceLogin\(msg\) \{[\s\S]*?this\._cancelSyncHealth\(\);\s+this\.currentUser = null/);
    assert.match(main, /async logout\(\) \{[\s\S]*?this\._cancelSyncHealth\(\);\s+this\.setState\(\{ currentUser: null/);
    assert.match(main, /if \(!this\._canOrderData\(\)\) \{ this\._cancelSyncHealth\(\);/);
});

test('동작: 옛 요청이 지연 중 계정이 바뀌어도 새 회차 조회가 실제로 실행·반영된다', async () => {
    const src = main.match(/async loadCompHealth\(gen[\s\S]*?\n    \}\n    async loadChannelHealth/)[0].replace(/\n    async loadChannelHealth$/, '');
    const compSyncHealth = (l, o) => ({ l: l.length, o: o.length, tag: l[0]?.tag });
    const body = src.replace(/^async loadCompHealth/, 'async function loadCompHealth');
    const mk = (self) => new Function('compSyncHealth', `${body}; return loadCompHealth;`)(compSyncHealth).bind(self);
    let release; const slow = new Promise(r => { release = r; });
    let calls = 0;
    const self = {
        currentUser: { id: 'A' }, _activeOrg: 'o1', _compHealthGen: 1,
        _canMenu: () => true, requestRender() {},
        _syncScope() { return `${this.currentUser?.id || ''}|${this._activeOrg || ''}`; },
        supabase: { from: () => { const n = ++calls; const b = { select: () => b, eq: () => b, or: () => b, order: () => b,
            limit: () => (n <= 2 ? slow.then(() => ({ data: [{ tag: 'old' }] })) : Promise.resolve({ data: [{ tag: 'new' }] })) }; return b; } },
    };
    const load = mk(self);
    const oldP = load(1, self._syncScope());           // 옛 계정 요청(지연)
    self.currentUser = { id: 'B' }; self._compHealthGen = 2;   // 계정 전환
    await load(2, self._syncScope());                  // 새 회차는 옛 요청을 기다리지 않고 실행
    assert.equal(self.compSyncHealth.tag, 'new');
    release(); await oldP;                             // 옛 요청이 끝나도 새 값을 덮지 못한다
    assert.equal(self.compSyncHealth.tag, 'new');
});

test('홈 보조 조회(경고 띠·밀린 일·조간)는 자동·수동 로그인 모두 같은 예약(_scheduleHomeAux)으로 홈 뒤에 나간다', () => {
    const fn = main.match(/_scheduleHomeAux\(\) \{[\s\S]*?\n    \}\n/)[0];
    assert.match(fn, /this\._afterHomeReady\(\(\) => this\.loadChannelHealth\(\), 0\)/);
    assert.match(fn, /this\._afterHomeReady\(\(\) => \{ this\._backlogPending = false; this\.loadBacklogData\(\); \}, 1200\)/);
    assert.match(fn, /this\._afterHomeReady\(\(\) => this\._maybeMorning\(\), 2500\)/);
    assert.equal((main.match(/this\._scheduleHomeAux\(\)/g) || []).length, 2, '자동·수동 로그인 두 경로가 같은 예약을 쓴다');
    assert.doesNotMatch(main, /setTimeout\(\(\) => this\.loadBacklogData\(\), 1400\)/, '옛 고정 1.4초 예약이 남아 있으면 안 됨');
    assert.match(main, /_backlogLoading \|\| this\._backlogPending\) \? '<div class="backlog-bar loading">/, '대기 중엔 빈 칸이 아니라 불러오는 중으로 보인다');
    assert.match(main, /_cancelSyncHealth\(\) \{[\s\S]*?this\._backlogPending = false;/);
});

test('동작: 주문 요청이 매출 뷰보다 먼저 실제로 나가고, 매출 뷰는 주문 응답을 기다리지 않는다', async () => {
    const src = main.match(/async loadOrders\(\) \{[\s\S]*?\n    \}\n/)[0].replace(/^async loadOrders/, 'async function loadOrders');
    const order = [];
    const builder = { select() { return this; }, order() { return this; }, limit() { return this; },
        then(res, rej) { order.push('orders:start'); return new Promise(r => setTimeout(() => r({ data: [], error: null }), 80)).then(res, rej); } };
    const self = { _canOrderRows: () => true, _ordersLoading: false, _ordersLoaded: false, requestRender() {}, showToast() {}, _loadNewRepeat() {},
        supabase: { from: () => builder },
        _reloadSalesAgg() { order.push('agg:start'); return new Promise(r => setTimeout(() => { order.push('agg:done'); r(); }, 10)); },
        _itemsFor: async () => [] };
    await new Function(`${src}; return loadOrders;`)().call(self);
    assert.deepEqual(order.slice(0, 2), ['orders:start', 'agg:start'], '주문 요청이 먼저 나가고 곧바로 매출 뷰가 출발');
    assert.ok(order.indexOf('agg:start') < 3 && order.indexOf('agg:done') !== -1);
});

test('동작: _afterHomeReady 는 첫 로딩이 끝나야 실행하고, 그 사이 로그아웃하면 버린다', async () => {
    const src = main.match(/_afterHomeReady\(fn, delay = 0\) \{[\s\S]*?\n    \}\n/)[0];
    const f = new Function(`return { ${src} }`)()._afterHomeReady;
    const mk = () => ({ currentUser: { id: 'A' }, _activeOrg: 'o', _isInitialLoading: true, _ordersLoading: false, _syncScope() { return `${this.currentUser?.id || ''}|${this._activeOrg}`; } });
    const a = mk(); let ran = 0;
    f.call(a, () => ran++, 0);
    await new Promise(r => setTimeout(r, 1200)); assert.equal(ran, 0, '첫 로딩 중엔 실행 안 함');
    a._isInitialLoading = false; await new Promise(r => setTimeout(r, 1200)); assert.equal(ran, 1, '끝나면 실행');
    const b = mk(); let ran2 = 0; f.call(b, () => ran2++, 0); b.currentUser = null; b._isInitialLoading = false;
    await new Promise(r => setTimeout(r, 1500)); assert.equal(ran2, 0, '로그아웃하면 버림');
});
