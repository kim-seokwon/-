//  수집 경고띠 — 주문·홈·연동 = 큰 띠, 그 밖(지출·재고·CS…) = 작은 칩. main.js 의 실제 _syncWarnBar 를 돌린다.
import test from 'node:test'; import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const a = src.indexOf('    _syncWarnBar(view) {'); const b = src.indexOf('    hideSyncWarn() {', a);
assert.ok(a > 0 && b > a);
const T = new Function('kstYMD', `return class T { ${src.slice(a, b)} _vesc(s) { return String(s); } }`)(() => '2026-12-07');
const mk = rows => { const t = new T(); t.chanHealth = rows; t._syncWarnHidden = null; return t; };
const DOWN = [{ status: 'down', brand: '하이헤이호', channel: 'eland', mall_key: 'k', mins_since_sync: 5000 }];
const big = h => /class="syncwarn"/.test(h), small = h => /class="syncwarn small"/.test(h);
test('주문·홈·연동은 큰 띠', () => { for (const v of ['orders', 'home', 'integrations']) { const h = mk(DOWN)._syncWarnBar(v); assert.ok(big(h) && !small(h), v); } });
test('지출·재고·CS 등은 작은 칩', () => { for (const v of ['expenses', 'inventory', 'cs', 'products']) { const h = mk(DOWN)._syncWarnBar(v); assert.ok(small(h) && !big(h), v); } });
test('정상이면 어디서도 없음 · 오늘 닫았으면 없음', () => {
    assert.equal(mk([{ status: 'ok' }])._syncWarnBar('home'), '');
    const t = mk(DOWN); t._syncWarnHidden = '2026-12-07'; assert.equal(t._syncWarnBar('home'), '');
});
test('홈 화면이 실제로 띠를 호출한다(배선)', () => {
    const r = src.indexOf('    renderHome(products) {'); const e = src.indexOf('    _myBundle() {', r);
    assert.match(src.slice(r, e), /\$\{this\._syncWarnBar\('home'\)\}/);
    assert.match(src, /\$\{this\._syncWarnBar\(view\)\}\$\{inner\}/);   // _appShell 경유 화면
});
