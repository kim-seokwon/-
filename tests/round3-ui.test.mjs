import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const main = readFileSync(new URL('../main.js', import.meta.url), 'utf8');
const method = name => {
    const m = main.match(new RegExp(`\\n    ${name}\\([^\\n]*\\) \\{[\\s\\S]*?\\n    \\}\\n`));
    assert.ok(m, name);
    return new Function(`return ({${m[0]}}).${name}`)();
};

test('날짜: 상세는 YYYY-MM-DD, 일정 저장 값은 점 형식 그대로', () => {
    const f = method('formatDateToUI');
    assert.equal(f('2026.12.7'), '2026-12-07');
    assert.equal(f('26-1-2'), '2026-01-02');
    assert.match(main, /p_deadline: pk\.open \? this\.formatDateToUI\(pk\.open\)\.replaceAll\('-', '\.'\) : null/);
});

test('광고 변경 메모: 같은 내용은 두 번 쌓지 않는다', () => {
    const app = {}, req = method('requestAdAction');
    const a = { set_id: 's1', action: 'raise', before: '1원', after: '2원' };
    assert.ok(req.call(app, a));
    assert.equal(req.call(app, a), null);
    assert.ok(req.call(app, { ...a, after: '3원' }));
    assert.equal(app._snsActionQueue.length, 2);
    assert.doesNotMatch(main, /실행 요청 큐에/);
});

test('몰 검색: 다시 그리지 않고 맞는 줄만 남긴다', () => {
    const rows = ['alpha몰', 'beta'].map(shop => ({ dataset: { shop }, hidden: false }));
    const app = {};
    method('cskuShopSearch').call(app, { value: ' ALPHA ', closest: () => ({ querySelectorAll: () => rows }) });
    assert.deepEqual(rows.map(r => r.hidden), [false, true]);
});
