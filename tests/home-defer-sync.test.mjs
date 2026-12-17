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
